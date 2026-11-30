using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using OGHost.Agent.Models;

namespace OGHost.Agent.Services;

/// <summary>
/// All communication with the OG HOST control plane. Outbound HTTPS only —
/// the agent never listens on a port, so it works behind NAT and CGNAT with
/// no router or firewall configuration.
/// </summary>
public sealed class ControlPlaneClient
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IHttpClientFactory _httpFactory;
    private readonly AgentConfigStore _config;
    private readonly ILogger<ControlPlaneClient> _logger;

    public ControlPlaneClient(
        IHttpClientFactory httpFactory, AgentConfigStore config, ILogger<ControlPlaneClient> logger)
    {
        _httpFactory = httpFactory;
        _config = config;
        _logger = logger;
    }

    private HttpClient Http => _httpFactory.CreateClient(ControlPlaneHttp.ClientName);

    private HttpRequestMessage Create(HttpMethod method, string path)
    {
        var baseUrl = _config.Options.ControlPlaneUrl.TrimEnd('/');
        if (!ControlPlaneUrlPolicy.IsAllowed(baseUrl))
            throw new InvalidOperationException("ControlPlaneUrl must use HTTPS except for localhost development.");
        var request = new HttpRequestMessage(method, $"{baseUrl}{path}");
        var token = _config.Options.NodeToken;
        if (!string.IsNullOrWhiteSpace(token))
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        return request;
    }

    /// <summary>Exchange a pairing code for a node id + long-lived token.</summary>
    public async Task<PairingClaimResponse?> ClaimPairingAsync(
        string code, string hostname, string os, string agentVersion, CancellationToken ct)
    {
        using var request = Create(HttpMethod.Post, "/api/agent/pairing/claim");
        request.Content = JsonContent.Create(
            new PairingClaimRequest(code, _config.Options.PairingCodeId, hostname, os, agentVersion), options: JsonOptions);
        using var response = await Http.SendAsync(request, ct);
        var body = await response.Content.ReadAsStringAsync(ct);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Pairing failed ({Status}): {Body}", (int)response.StatusCode, Truncate(body));
            return null;
        }
        return JsonSerializer.Deserialize<PairingClaimResponse>(body, JsonOptions);
    }

    public async Task<bool> SendHeartbeatAsync(HeartbeatRequest payload, CancellationToken ct)
    {
        using var request = Create(HttpMethod.Post, "/api/agent/heartbeat");
        request.Content = JsonContent.Create(payload, options: JsonOptions);
        using var response = await Http.SendAsync(request, ct);
        if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
        {
            _logger.LogError("Control plane rejected the node token. Rotate it from the Devices page and update config.json.");
            return false;
        }
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Heartbeat failed with {Status}", (int)response.StatusCode);
            return false;
        }
        return true;
    }

    public async Task<IReadOnlyList<NodeCommand>> PollCommandsAsync(CancellationToken ct)
    {
        using var request = Create(HttpMethod.Get, "/api/agent/commands/poll");
        using var response = await Http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode)
        {
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
                _logger.LogError("Command polling was rejected. The node may have been revoked or its token rotated.");
            else
                _logger.LogWarning("Command poll failed with {Status}", (int)response.StatusCode);
            throw new HttpRequestException($"Command poll returned HTTP {(int)response.StatusCode}.");
        }
        var body = await response.Content.ReadAsStringAsync(ct);
        var parsed = JsonSerializer.Deserialize<PollResponse>(body, JsonOptions);
        return parsed?.Commands ?? Array.Empty<NodeCommand>();
    }

    public async Task<(bool Started, string? Error)> StartCommandAsync(string commandId, CancellationToken ct)
    {
        using var request = Create(HttpMethod.Post, "/api/agent/commands/start");
        request.Content = JsonContent.Create(new { command_id = commandId }, options: JsonOptions);
        try
        {
            using var response = await Http.SendAsync(request, ct);
            if (response.IsSuccessStatusCode) return (true, null);
            var body = await response.Content.ReadAsStringAsync(ct);
            _logger.LogWarning("Command {Id} could not start ({Status}): {Body}", commandId, (int)response.StatusCode, Truncate(body));
            return (false, response.StatusCode == System.Net.HttpStatusCode.Conflict
                ? "Command execution was refused because its claim or target authorization is no longer valid."
                : $"Control plane refused command execution (HTTP {(int)response.StatusCode}).");
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not authorize start of command {Id}", commandId);
            return (false, "Could not confirm command authorization with the control plane; command was not executed.");
        }
    }

    public async Task<bool> ReportResultAsync(
        string commandId, bool success, object? result, string? error, CancellationToken ct)
    {
        var payload = new CommandResultRequest(
            commandId,
            success ? "completed" : "failed",
            result,
            error is null ? null : Truncate(error, 1800));

        for (var attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                using var request = Create(HttpMethod.Post, "/api/agent/commands/result");
                request.Content = JsonContent.Create(payload, options: JsonOptions);
                using var response = await Http.SendAsync(request, ct);
                if (response.IsSuccessStatusCode) return true;
                if (response.StatusCode == System.Net.HttpStatusCode.Conflict)
                {
                    var conflict = await response.Content.ReadAsStringAsync(ct);
                    _logger.LogError("Control plane rejected conflicting/terminal result for command {Id}: {Body}", commandId, Truncate(conflict));
                    return true; // Terminal conflict: do not retry forever or overwrite the authoritative state.
                }
                _logger.LogWarning("Failed to report command {Id} result ({Status}), attempt {Attempt}/3",
                    commandId, (int)response.StatusCode, attempt);
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Could not report command {Id} result, attempt {Attempt}/3", commandId, attempt);
            }

            if (attempt < 3)
            {
                try { await Task.Delay(TimeSpan.FromSeconds(attempt * 2), ct); }
                catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
            }
        }
        return false;
    }

    public async Task PushConsoleLogsAsync(string serverId, IReadOnlyList<ConsoleLogLine> lines, CancellationToken ct)
    {
        if (lines.Count == 0) return;
        using var request = Create(HttpMethod.Post, "/api/agent/console-logs");
        request.Content = JsonContent.Create(new ConsoleLogBatch(serverId, lines), options: JsonOptions);
        try
        {
            await Http.SendAsync(request, ct);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Console log push failed; will retry next batch");
        }
    }

    public async Task PushEventAsync(string eventType, string? message, CancellationToken ct)
    {
        using var request = Create(HttpMethod.Post, "/api/agent/events");
        request.Content = JsonContent.Create(new NodeEventRequest(eventType, Truncate(message ?? string.Empty, 1800)), options: JsonOptions);
        try
        {
            await Http.SendAsync(request, ct);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Event push failed ({Type})", eventType);
        }
    }

    internal static string Truncate(string value, int max = 500) =>
        value.Length <= max ? value : value[..max] + "…";
}
