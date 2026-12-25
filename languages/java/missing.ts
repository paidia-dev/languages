/**
 * The public classes of `java.base` that the class library here does not have, by their packages. A
 * program that names one gets a sentence (./sources.ts). The `java-results` check compares the list with
 * the JDK's classes and the built module, and prints what to change.
 */
export const MISSING: Record<string, string> = {
  "java.io": `
    CharConversionException FileDescriptor FilePermission FilterWriter IOError
    InvalidObjectException LineNumberInputStream LineNumberReader NotActiveException
    NotSerializableException ObjectInput ObjectInputFilter ObjectInputStream
    ObjectInputValidation ObjectOutput ObjectOutputStream ObjectStreamClass
    ObjectStreamConstants ObjectStreamField OptionalDataException PipedReader PipedWriter
    SequenceInputStream Serial SerializablePermission StreamCorruptedException
    StringBufferInputStream SyncFailedException WriteAbortedException`,
  "java.lang": `
    BootstrapMethodError ClassCircularityError ClassFormatError
    EnumConstantNotPresentException ExceptionInInitializerError IllegalCallerException
    InstantiationError LayerInstantiationException Module ModuleLayer Process ProcessBuilder
    ProcessHandle RuntimePermission ScopedValue StableValue StackWalker ThreadGroup
    TypeNotPresentException UnknownError UnsatisfiedLinkError UnsupportedClassVersionError
    VerifyError WrongThreadException`,
  "java.lang.annotation": `
    AnnotationFormatError AnnotationTypeMismatchException IncompleteAnnotationException Native
    Repeatable`,
  "java.lang.classfile": `
    AccessFlags Annotation AnnotationElement AnnotationValue Attribute AttributeMapper
    AttributedElement Attributes BootstrapMethodEntry BufWriter ClassBuilder ClassElement
    ClassFile ClassFileBuilder ClassFileElement ClassFileTransform ClassFileVersion
    ClassHierarchyResolver ClassModel ClassReader ClassSignature ClassTransform CodeBuilder
    CodeElement CodeModel CodeTransform CompoundElement CustomAttribute FieldBuilder
    FieldElement FieldModel FieldTransform Instruction Interfaces Label MethodBuilder
    MethodElement MethodModel MethodSignature MethodTransform Opcode PseudoInstruction
    Signature Superclass TypeAnnotation TypeKind`,
  "java.lang.classfile.attribute": `
    AnnotationDefaultAttribute BootstrapMethodsAttribute CharacterRangeInfo
    CharacterRangeTableAttribute CodeAttribute CompilationIDAttribute ConstantValueAttribute
    DeprecatedAttribute EnclosingMethodAttribute ExceptionsAttribute InnerClassInfo
    InnerClassesAttribute LineNumberInfo LineNumberTableAttribute LocalVariableInfo
    LocalVariableTableAttribute LocalVariableTypeInfo LocalVariableTypeTableAttribute
    MethodParameterInfo MethodParametersAttribute ModuleAttribute ModuleExportInfo
    ModuleHashInfo ModuleHashesAttribute ModuleMainClassAttribute ModuleOpenInfo
    ModulePackagesAttribute ModuleProvideInfo ModuleRequireInfo ModuleResolutionAttribute
    ModuleTargetAttribute NestHostAttribute NestMembersAttribute PermittedSubclassesAttribute
    RecordAttribute RecordComponentInfo RuntimeInvisibleAnnotationsAttribute
    RuntimeInvisibleParameterAnnotationsAttribute RuntimeInvisibleTypeAnnotationsAttribute
    RuntimeVisibleAnnotationsAttribute RuntimeVisibleParameterAnnotationsAttribute
    RuntimeVisibleTypeAnnotationsAttribute SignatureAttribute SourceDebugExtensionAttribute
    SourceFileAttribute SourceIDAttribute StackMapFrameInfo StackMapTableAttribute
    SyntheticAttribute UnknownAttribute`,
  "java.lang.classfile.constantpool": `
    AnnotationConstantValueEntry ClassEntry ConstantDynamicEntry ConstantPool
    ConstantPoolBuilder ConstantPoolException ConstantValueEntry DoubleEntry
    DynamicConstantPoolEntry FieldRefEntry FloatEntry IntegerEntry InterfaceMethodRefEntry
    InvokeDynamicEntry LoadableConstantEntry LongEntry MemberRefEntry MethodHandleEntry
    MethodRefEntry MethodTypeEntry ModuleEntry NameAndTypeEntry PackageEntry PoolEntry
    StringEntry Utf8Entry`,
  "java.lang.classfile.instruction": `
    ArrayLoadInstruction ArrayStoreInstruction BranchInstruction CharacterRange
    ConstantInstruction ConvertInstruction DiscontinuedInstruction ExceptionCatch
    FieldInstruction IncrementInstruction InvokeDynamicInstruction InvokeInstruction
    LabelTarget LineNumber LoadInstruction LocalVariable LocalVariableType
    LookupSwitchInstruction MonitorInstruction NewMultiArrayInstruction NewObjectInstruction
    NewPrimitiveArrayInstruction NewReferenceArrayInstruction NopInstruction
    OperatorInstruction ReturnInstruction StackInstruction StoreInstruction SwitchCase
    TableSwitchInstruction ThrowInstruction TypeCheckInstruction`,
  "java.lang.constant": `
    Constable ConstantDesc ConstantDescs DirectMethodHandleDesc DynamicCallSiteDesc
    DynamicConstantDesc MethodHandleDesc MethodTypeDesc ModuleDesc PackageDesc`,
  "java.lang.foreign": `
    AddressLayout Arena FunctionDescriptor GroupLayout Linker MemoryLayout MemorySegment
    PaddingLayout SegmentAllocator SequenceLayout StructLayout SymbolLookup UnionLayout
    ValueLayout`,
  "java.lang.invoke": `
    ConstantCallSite MethodHandleProxies MutableCallSite StringConcatException SwitchPoint
    VarHandle VolatileCallSite WrongMethodTypeException`,
  "java.lang.module": `
    Configuration FindException InvalidModuleDescriptorException ModuleDescriptor ModuleFinder
    ModuleReader ModuleReference ResolutionException ResolvedModule`,
  "java.lang.ref": "PhantomReference",
  "java.lang.reflect": `
    AccessFlag AnnotatedArrayType AnnotatedParameterizedType AnnotatedType
    AnnotatedTypeVariable AnnotatedWildcardType ClassFileFormatVersion
    GenericSignatureFormatError InaccessibleObjectException
    MalformedParameterizedTypeException MalformedParametersException Parameter RecordComponent
    ReflectPermission`,
  "java.lang.runtime": "ExactConversionsSupport",
  "java.net": `
    Authenticator BindException CacheRequest CacheResponse ConnectException ContentHandler
    ContentHandlerFactory CookieHandler CookieManager CookiePolicy CookieStore DatagramPacket
    DatagramSocket DatagramSocketImpl DatagramSocketImplFactory FileNameMap HttpCookie
    HttpRetryException IDN Inet4Address Inet6Address InetAddress InetSocketAddress
    InterfaceAddress JarURLConnection MulticastSocket NetPermission NetworkInterface
    NoRouteToHostException PasswordAuthentication PortUnreachableException ProtocolFamily
    Proxy ProxySelector ResponseCache SecureCacheResponse ServerSocket Socket SocketAddress
    SocketException SocketImpl SocketImplFactory SocketOption SocketOptions SocketPermission
    SocketTimeoutException StandardProtocolFamily StandardSocketOptions URLClassLoader
    URLPermission UnixDomainSocketAddress UnknownHostException`,
  "java.net.spi": "InetAddressResolver InetAddressResolverProvider URLStreamHandlerProvider",
  "java.nio": "MappedByteBuffer",
  "java.nio.channels": `
    AcceptPendingException AlreadyBoundException AlreadyConnectedException
    AsynchronousByteChannel AsynchronousChannel AsynchronousChannelGroup
    AsynchronousCloseException AsynchronousFileChannel AsynchronousServerSocketChannel
    AsynchronousSocketChannel CancelledKeyException Channels ClosedByInterruptException
    ClosedSelectorException CompletionHandler ConnectionPendingException DatagramChannel
    FileChannel FileLock FileLockInterruptionException GatheringByteChannel
    IllegalBlockingModeException IllegalChannelGroupException IllegalSelectorException
    InterruptedByTimeoutException InterruptibleChannel MembershipKey MulticastChannel
    NetworkChannel NoConnectionPendingException NotYetBoundException NotYetConnectedException
    OverlappingFileLockException Pipe ReadPendingException ScatteringByteChannel
    SelectableChannel SelectionKey Selector ServerSocketChannel ShutdownChannelGroupException
    SocketChannel UnresolvedAddressException UnsupportedAddressTypeException
    WritePendingException`,
  "java.nio.channels.spi": `
    AbstractInterruptibleChannel AbstractSelectableChannel AbstractSelectionKey
    AbstractSelector AsynchronousChannelProvider SelectorProvider`,
  "java.nio.charset.spi": "CharsetProvider",
  "java.nio.file": `
    AtomicMoveNotSupportedException ClosedDirectoryStreamException ClosedWatchServiceException
    FileStore FileSystemLoopException LinkPermission NotLinkException PathMatcher
    ProviderMismatchException SecureDirectoryStream StandardWatchEventKinds WatchEvent
    WatchKey WatchService Watchable`,
  "java.nio.file.attribute": `
    AclEntry AclEntryFlag AclEntryPermission AclEntryType AclFileAttributeView AttributeView
    BasicFileAttributeView DosFileAttributeView DosFileAttributes FileAttributeView
    FileOwnerAttributeView FileStoreAttributeView GroupPrincipal PosixFileAttributeView
    PosixFileAttributes PosixFilePermission PosixFilePermissions UserDefinedFileAttributeView
    UserPrincipal UserPrincipalLookupService UserPrincipalNotFoundException`,
  "java.nio.file.spi": "FileTypeDetector",
  "java.security": `
    AlgorithmConstraints AlgorithmParameterGenerator AlgorithmParameterGeneratorSpi
    AlgorithmParameters AlgorithmParametersSpi AllPermission AsymmetricKey AuthProvider
    BasicPermission Certificate CodeSigner CodeSource CryptoPrimitive DEREncodable
    DigestException DigestInputStream DigestOutputStream DomainCombiner
    DomainLoadStoreParameter DrbgParameters GuardedObject Identity IdentityScope
    InvalidAlgorithmParameterException InvalidKeyException InvalidParameterException Key
    KeyException KeyFactory KeyFactorySpi KeyManagementException KeyPair KeyPairGenerator
    KeyPairGeneratorSpi KeyRep KeyStore KeyStoreException KeyStoreSpi MessageDigest
    MessageDigestSpi NoSuchProviderException PEMDecoder PEMEncoder PEMRecord PKCS12Attribute
    PermissionCollection Permissions Policy PolicySpi Principal PrivateKey ProtectionDomain
    Provider ProviderException PublicKey SecureClassLoader SecureRandomParameters
    SecureRandomSpi Security SecurityPermission Signature SignatureException SignatureSpi
    SignedObject Signer Timestamp URIParameter UnrecoverableEntryException
    UnrecoverableKeyException UnresolvedPermission`,
  "java.security.cert": `
    CRL CRLException CRLReason CRLSelector CertPath CertPathBuilder CertPathBuilderException
    CertPathBuilderResult CertPathBuilderSpi CertPathChecker CertPathParameters
    CertPathValidator CertPathValidatorException CertPathValidatorResult CertPathValidatorSpi
    CertSelector CertStore CertStoreException CertStoreParameters CertStoreSpi Certificate
    CertificateEncodingException CertificateException CertificateExpiredException
    CertificateFactory CertificateFactorySpi CertificateNotYetValidException
    CertificateParsingException CertificateRevokedException CollectionCertStoreParameters
    Extension LDAPCertStoreParameters PKIXBuilderParameters PKIXCertPathBuilderResult
    PKIXCertPathChecker PKIXCertPathValidatorResult PKIXParameters PKIXReason
    PKIXRevocationChecker PolicyNode PolicyQualifierInfo TrustAnchor URICertStoreParameters
    X509CRL X509CRLEntry X509CRLSelector X509CertSelector X509Certificate X509Extension`,
  "java.security.interfaces": `
    DSAKey DSAKeyPairGenerator DSAParams DSAPrivateKey DSAPublicKey ECKey ECPrivateKey
    ECPublicKey EdECKey EdECPrivateKey EdECPublicKey RSAKey RSAMultiPrimePrivateCrtKey
    RSAPrivateCrtKey RSAPrivateKey RSAPublicKey XECKey XECPrivateKey XECPublicKey`,
  "java.security.spec": `
    AlgorithmParameterSpec DSAGenParameterSpec DSAParameterSpec DSAPrivateKeySpec
    DSAPublicKeySpec ECField ECFieldF2m ECFieldFp ECGenParameterSpec ECParameterSpec ECPoint
    ECPrivateKeySpec ECPublicKeySpec EdDSAParameterSpec EdECPoint EdECPrivateKeySpec
    EdECPublicKeySpec EllipticCurve EncodedKeySpec InvalidKeySpecException
    InvalidParameterSpecException KeySpec MGF1ParameterSpec NamedParameterSpec
    PKCS8EncodedKeySpec PSSParameterSpec RSAKeyGenParameterSpec RSAMultiPrimePrivateCrtKeySpec
    RSAOtherPrimeInfo RSAPrivateCrtKeySpec RSAPrivateKeySpec RSAPublicKeySpec
    X509EncodedKeySpec XECPrivateKeySpec XECPublicKeySpec`,
  "java.text": `
    Bidi BreakIterator CollationElementIterator CollationKey Collator CompactNumberFormat
    ListFormat Normalizer RuleBasedCollator StringCharacterIterator`,
  "java.text.spi": `
    BreakIteratorProvider CollatorProvider DateFormatProvider DateFormatSymbolsProvider
    DecimalFormatSymbolsProvider NumberFormatProvider`,
  "java.time": "InstantSource",
  "java.util": `
    EventListenerProxy HexFormat IllformedLocaleException InvalidPropertiesFormatException
    MissingFormatArgumentException PropertyPermission SimpleTimeZone SplittableRandom
    TooManyListenersException UnknownFormatFlagsException`,
  "java.util.concurrent": `
    AbstractExecutorService BlockingDeque BrokenBarrierException CompletableFuture
    CompletionException CompletionService CompletionStage ConcurrentLinkedDeque
    ConcurrentLinkedQueue ConcurrentNavigableMap ConcurrentSkipListMap ConcurrentSkipListSet
    CountDownLatch CountedCompleter CyclicBarrier DelayQueue Delayed Exchanger
    ExecutorCompletionService ExecutorService Executors ForkJoinPool ForkJoinTask
    ForkJoinWorkerThread Future FutureTask LinkedBlockingQueue LinkedTransferQueue Phaser
    PriorityBlockingQueue RecursiveAction RecursiveTask RejectedExecutionException
    RejectedExecutionHandler RunnableFuture RunnableScheduledFuture ScheduledExecutorService
    ScheduledFuture ScheduledThreadPoolExecutor Semaphore StructureViolationException
    StructuredTaskScope SubmissionPublisher SynchronousQueue ThreadFactory ThreadPoolExecutor
    TimeoutException TransferQueue`,
  "java.util.concurrent.atomic": `
    AtomicIntegerArray AtomicLongArray AtomicMarkableReference AtomicReferenceArray
    AtomicStampedReference DoubleAccumulator DoubleAdder LongAccumulator LongAdder`,
  "java.util.concurrent.locks": `
    AbstractOwnableSynchronizer AbstractQueuedLongSynchronizer AbstractQueuedSynchronizer
    Condition Lock LockSupport ReadWriteLock ReentrantLock ReentrantReadWriteLock StampedLock`,
  "java.util.random": "RandomGeneratorFactory",
  "java.util.spi": `
    AbstractResourceBundleProvider CalendarDataProvider CalendarNameProvider
    CurrencyNameProvider LocaleNameProvider LocaleServiceProvider
    ResourceBundleControlProvider ResourceBundleProvider TimeZoneNameProvider ToolProvider`,
  "java.util.stream": "Gatherer Gatherers",
  "java.util.zip": "CRC32C DeflaterInputStream InflaterOutputStream ZipError",
  "javax.crypto": `
    AEADBadTagException BadPaddingException Cipher CipherInputStream CipherOutputStream
    CipherSpi DecapsulateException EncryptedPrivateKeyInfo ExemptionMechanism
    ExemptionMechanismException ExemptionMechanismSpi IllegalBlockSizeException KDF
    KDFParameters KDFSpi KEM KEMSpi KeyAgreement KeyAgreementSpi KeyGenerator KeyGeneratorSpi
    Mac MacSpi NoSuchPaddingException NullCipher SealedObject SecretKey SecretKeyFactory
    SecretKeyFactorySpi ShortBufferException`,
  "javax.crypto.interfaces": "DHKey DHPrivateKey DHPublicKey PBEKey",
  "javax.crypto.spec": `
    ChaCha20ParameterSpec DESKeySpec DESedeKeySpec DHGenParameterSpec DHParameterSpec
    DHPrivateKeySpec DHPublicKeySpec GCMParameterSpec HKDFParameterSpec IvParameterSpec
    OAEPParameterSpec PBEKeySpec PBEParameterSpec PSource RC2ParameterSpec RC5ParameterSpec
    SecretKeySpec`,
  "javax.net": "ServerSocketFactory SocketFactory",
  "javax.net.ssl": `
    CertPathTrustManagerParameters ExtendedSSLSession HandshakeCompletedEvent
    HandshakeCompletedListener HostnameVerifier HttpsURLConnection KeyManager
    KeyManagerFactory KeyManagerFactorySpi KeyStoreBuilderParameters ManagerFactoryParameters
    SNIHostName SNIMatcher SNIServerName SSLContext SSLContextSpi SSLEngine SSLEngineResult
    SSLException SSLHandshakeException SSLKeyException SSLParameters
    SSLPeerUnverifiedException SSLPermission SSLProtocolException SSLServerSocket
    SSLServerSocketFactory SSLSession SSLSessionBindingEvent SSLSessionBindingListener
    SSLSessionContext SSLSocket SSLSocketFactory StandardConstants TrustManager
    TrustManagerFactory TrustManagerFactorySpi X509ExtendedKeyManager X509ExtendedTrustManager
    X509KeyManager X509TrustManager`,
  "javax.security.auth": `
    AuthPermission DestroyFailedException Destroyable PrivateCredentialPermission
    RefreshFailedException Refreshable Subject SubjectDomainCombiner`,
  "javax.security.auth.callback": `
    Callback CallbackHandler ChoiceCallback ConfirmationCallback LanguageCallback NameCallback
    PasswordCallback TextInputCallback TextOutputCallback UnsupportedCallbackException`,
  "javax.security.auth.login": `
    AccountException AccountExpiredException AccountLockedException AccountNotFoundException
    AppConfigurationEntry Configuration ConfigurationSpi CredentialException
    CredentialExpiredException CredentialNotFoundException FailedLoginException LoginContext
    LoginException`,
  "javax.security.auth.spi": "LoginModule",
  "javax.security.auth.x500": "X500Principal X500PrivateCredential",
  "javax.security.cert": `
    Certificate CertificateEncodingException CertificateException CertificateExpiredException
    CertificateNotYetValidException CertificateParsingException X509Certificate`,
};
