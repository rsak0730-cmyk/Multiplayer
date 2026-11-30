using System.Collections.Concurrent;

namespace OGHost.Agent.Services;

/// <summary>Prevents a command from being dispatched twice within one agent process.</summary>
public sealed class CommandExecutionGuard
{
    private readonly ConcurrentDictionary<string, byte> _active = new(StringComparer.Ordinal);

    public bool TryStart(string commandId) => _active.TryAdd(commandId, 0);

    public bool Finish(string commandId) => _active.TryRemove(commandId, out _);
}
