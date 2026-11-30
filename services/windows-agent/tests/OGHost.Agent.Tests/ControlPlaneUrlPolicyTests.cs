using Xunit;

namespace OGHost.Agent.Tests;

public sealed class ControlPlaneUrlPolicyTests
{
    [Theory]
    [InlineData("https://example.org", true)]
    [InlineData("https://example.org/", true)]
    [InlineData("http://localhost:3000", true)]
    [InlineData("http://127.0.0.1:3000", true)]
    [InlineData("http://example.org", false)]
    [InlineData("ftp://example.org", false)]
    [InlineData("/relative/path", false)]
    [InlineData("https://user:password@example.org", false)]
    [InlineData("https://example.org/?token=secret", false)]
    [InlineData("https://example.org/#fragment", false)]
    public void Allows_secure_remote_and_loopback_only(string? url, bool expected) =>
        Assert.Equal(expected, ControlPlaneUrlPolicy.IsAllowed(url));
}
