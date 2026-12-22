package jdk.internal.misc;

/** For OpenJDK's `CopyOnWriteArrayList`: its copy keeps the lock of the first, which is only slower. */
public class Unsafe {
    private static final Unsafe UNSAFE = new Unsafe();

    public static Unsafe getUnsafe() {
        return UNSAFE;
    }

    public long objectFieldOffset(Class<?> type, String field) {
        return 0;
    }

    public void putReference(Object object, long offset, Object value) {
    }
}
