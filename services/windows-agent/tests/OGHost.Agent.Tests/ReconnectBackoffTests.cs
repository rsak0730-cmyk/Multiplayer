using Xunit;

namespace OGHost.Agent.Tests;

public sealed class ReconnectBackoffTests
{
    [Fact]
    public void Starts_at_the_normal_poll_interval_and_doubles_after_failures()
    {
        var initial = TimeSpan.FromSeconds(4);
        var max = TimeSpan.FromSeconds(30);

        Assert.Equal(initial, ReconnectBackoff.Delay(0, initial, max));
        Assert.Equal(initial, ReconnectBackoff.Delay(1, initial, max));
        Assert.Equal(TimeSpan.FromSeconds(8), ReconnectBackoff.Delay(2, initial, max));
        Assert.Equal(TimeSpan.FromSeconds(16), ReconnectBackoff.Delay(3, initial, max));
    }

    [Fact]
    public void Never_exceeds_the_configured_maximum()
    {
        Assert.Equal(TimeSpan.FromSeconds(30), ReconnectBackoff.Delay(
            20, TimeSpan.FromSeconds(4), TimeSpan.FromSeconds(30)));
    }
}
