using OGHost.Agent.Services;
using Xunit;

namespace OGHost.Agent.Tests;

public sealed class CommandExecutionGuardTests
{
    [Fact]
    public async Task Allows_only_one_concurrent_execution_for_the_same_command_id()
    {
        var guard = new CommandExecutionGuard();
        var starts = await Task.WhenAll(Enumerable.Range(0, 64).Select(_ => Task.Run(() => guard.TryStart("cmd-1"))));

        Assert.Single(starts.Where(started => started));
        Assert.True(guard.Finish("cmd-1"));
        Assert.True(guard.TryStart("cmd-1"));
    }

    [Fact]
    public void Different_command_ids_can_execute_concurrently()
    {
        var guard = new CommandExecutionGuard();
        Assert.True(guard.TryStart("cmd-1"));
        Assert.True(guard.TryStart("cmd-2"));
        Assert.False(guard.Finish("missing"));
    }
}
