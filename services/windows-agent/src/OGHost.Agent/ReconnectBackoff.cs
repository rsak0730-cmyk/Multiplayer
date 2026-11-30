namespace OGHost.Agent;

/// <summary>Bounded exponential retry delay for outbound control-plane loops.</summary>
public static class ReconnectBackoff
{
    public static TimeSpan Delay(int consecutiveFailures, TimeSpan initial, TimeSpan maximum)
    {
        if (initial <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(initial));
        if (maximum < initial) throw new ArgumentOutOfRangeException(nameof(maximum));
        if (consecutiveFailures <= 0) return initial;

        var exponent = Math.Min(consecutiveFailures - 1, 30);
        var seconds = initial.TotalSeconds * Math.Pow(2, exponent);
        return TimeSpan.FromSeconds(Math.Min(seconds, maximum.TotalSeconds));
    }
}
