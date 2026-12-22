package jdk.internal.access;

import java.util.List;

public interface JavaUtilCollectionAccess {
    @SuppressWarnings("unchecked")
    default <E> List<E> listFromTrustedArray(Object[] elements) {
        return (List<E>) List.of(elements);
    }
}
