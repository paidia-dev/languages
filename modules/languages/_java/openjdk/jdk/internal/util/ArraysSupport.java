package jdk.internal.util;

import java.util.Collection;

/** What OpenJDK's collections ask of its class of this name. */
public class ArraysSupport {
    public static int newLength(int length, int least, int preferred) {
        return length + Math.max(least, preferred);
    }

    public static <T> T[] reverse(T[] array) {
        for (int i = 0, j = array.length - 1; i < j; i++, j--) {
            var element = array[i];
            array[i] = array[j];
            array[j] = element;
        }
        return array;
    }

    public static <T> T[] toArrayReversed(Collection<T> collection, T[] array) {
        var reversed = collection.toArray(array);
        for (int i = 0, j = collection.size() - 1; i < j; i++, j--) {
            var element = reversed[i];
            reversed[i] = reversed[j];
            reversed[j] = element;
        }
        return reversed;
    }
}
