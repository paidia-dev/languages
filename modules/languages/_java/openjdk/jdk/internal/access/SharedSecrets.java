package jdk.internal.access;

public class SharedSecrets {
    private static final JavaLangAccess LANG = new JavaLangAccess() { };
    private static final JavaUtilCollectionAccess COLLECTIONS = new JavaUtilCollectionAccess() { };

    public static JavaLangAccess getJavaLangAccess() {
        return LANG;
    }

    public static JavaUtilCollectionAccess getJavaUtilCollectionAccess() {
        return COLLECTIONS;
    }

    public static void setJavaUtilCollectionAccess(JavaUtilCollectionAccess access) {
    }
}
