using Microsoft.Extensions.Options;
using OGHost.Agent;
using OGHost.Agent.Services;
using Xunit;

namespace OGHost.Agent.Tests;

public sealed class CommandResultOutboxTests
{
    [Fact]
    public async Task Persists_result_across_store_recreation_and_removes_only_after_acknowledgement()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"oghost-outbox-{Guid.NewGuid():N}");
        var options = Options.Create(new AgentOptions { DataDirectory = directory });
        var first = new CommandResultOutbox(options, TestDoubles.Logger<CommandResultOutbox>());
        try
        {
            await first.EnqueueAsync("cmd-a", true, new { path = "worlds/alpha", count = 3 }, null, CancellationToken.None);

            var restarted = new CommandResultOutbox(options, TestDoubles.Logger<CommandResultOutbox>());
            var pending = await restarted.ReadPendingAsync(CancellationToken.None);
            var item = Assert.Single(pending).Result;
            Assert.Equal("cmd-a", item.CommandId);
            Assert.True(item.Success);
            Assert.Equal("worlds/alpha", item.Result!.Value.GetProperty("path").GetString());
            Assert.Equal(3, item.Result.Value.GetProperty("count").GetInt32());

            await restarted.AcknowledgeAsync(pending[0].Path, CancellationToken.None);
            Assert.Empty(await restarted.ReadPendingAsync(CancellationToken.None));
        }
        finally
        {
            if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public async Task Replacing_a_command_outcome_does_not_create_duplicate_outbox_entries()
    {
        var directory = Path.Combine(Path.GetTempPath(), $"oghost-outbox-{Guid.NewGuid():N}");
        var outbox = new CommandResultOutbox(Options.Create(new AgentOptions { DataDirectory = directory }), TestDoubles.Logger<CommandResultOutbox>());
        try
        {
            await outbox.EnqueueAsync("cmd-b", false, null, "first", CancellationToken.None);
            await outbox.EnqueueAsync("cmd-b", false, null, "final", CancellationToken.None);
            var pending = await outbox.ReadPendingAsync(CancellationToken.None);
            Assert.Equal("final", Assert.Single(pending).Result.Error);
        }
        finally
        {
            if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
        }
    }
}
