using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace OGHost.Agent.Services;

/// <summary>Durably stores completed command outcomes until the control plane acknowledges them.</summary>
public sealed class CommandResultOutbox
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly string _directory;
    private readonly ILogger<CommandResultOutbox> _logger;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public CommandResultOutbox(IOptions<AgentOptions> options, ILogger<CommandResultOutbox> logger)
    {
        _directory = Path.Combine(options.Value.DataDirectory, "command-results");
        _logger = logger;
    }

    public async Task<string> EnqueueAsync(string commandId, bool success, object? result, string? error, CancellationToken ct)
    {
        Directory.CreateDirectory(_directory);
        var path = Path.Combine(_directory, $"{commandId}.json");
        var temp = path + ".tmp";
        var item = new PendingCommandResult(commandId, success,
            result is null ? null : JsonSerializer.SerializeToElement(result, JsonOptions),
            error is null ? null : ControlPlaneClient.Truncate(error, 1800));

        await _gate.WaitAsync(ct);
        try
        {
            await using (var stream = File.Create(temp))
                await JsonSerializer.SerializeAsync(stream, item, JsonOptions, ct);
            File.Move(temp, path, overwrite: true);
        }
        finally
        {
            _gate.Release();
        }
        return path;
    }

    public async Task<IReadOnlyList<(string Path, PendingCommandResult Result)>> ReadPendingAsync(CancellationToken ct)
    {
        Directory.CreateDirectory(_directory);
        var results = new List<(string, PendingCommandResult)>();
        await _gate.WaitAsync(ct);
        try
        {
            foreach (var path in Directory.EnumerateFiles(_directory, "*.json").OrderBy(path => path, StringComparer.Ordinal))
            {
                try
                {
                    await using var stream = File.OpenRead(path);
                    var result = await JsonSerializer.DeserializeAsync<PendingCommandResult>(stream, JsonOptions, ct);
                    if (result is not null) results.Add((path, result));
                }
                catch (Exception ex) when (ex is IOException or JsonException)
                {
                    _logger.LogError(ex, "Could not read queued command result from {Path}; leaving it for inspection", path);
                }
            }
        }
        finally
        {
            _gate.Release();
        }
        return results;
    }

    public async Task AcknowledgeAsync(string path, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        finally
        {
            _gate.Release();
        }
    }
}

public sealed record PendingCommandResult(string CommandId, bool Success, JsonElement? Result, string? Error);
