package jdk.internal.misc;

/** What OpenJDK's classes ask of its class of this name: here is no archive. */
public class CDS {
    public static void initializeFromArchive(Class<?> type) {
    }

    /** Not 0, which would give `Set.of` and `Map.of` another order in each run. */
    public static long getRandomSeedForDumping() {
        return 1;
    }
}
