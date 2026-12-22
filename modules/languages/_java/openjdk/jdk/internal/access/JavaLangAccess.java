package jdk.internal.access;

/** What OpenJDK's collections and its reading of numbers ask of `java.lang`. */
public interface JavaLangAccess {
    default <E extends Enum<E>> E[] getEnumConstantsShared(Class<E> type) {
        return type.getEnumConstants();
    }

    default String join(String prefix, String suffix, String delimiter, String[] elements, int size) {
        var text = new StringBuilder(prefix);
        for (int i = 0; i < size; i++) {
            text.append(i == 0 ? "" : delimiter).append(elements[i]);
        }
        return text.append(suffix).toString();
    }

    default char uncheckedGetUTF16Char(byte[] text, int index) {
        throw new UnsupportedOperationException();
    }

    default void uncheckedPutCharUTF16(byte[] text, int index, int character) {
        throw new UnsupportedOperationException();
    }
}
