package java.lang.invoke;

/** What OpenJDK's `CopyOnWriteArrayList` asks of its class of this name for a copy of itself. */
public abstract class VarHandle {
    public static void releaseFence() {
    }
}
