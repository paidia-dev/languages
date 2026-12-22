// Two methods, made instruction by instruction, whose branches the interpreter once lost when it
// optimized them (languages/_dotnet/patch/native.ts): each must give what C# computes beside it.
using System.Reflection.Emit;

static int Get(int x) => x % 7; static bool More(int x) => x % 7 > 2; static bool Less(int x) => x % 7 < 5; static int Show(int a, int b, int c) => a * 100 + b * 10 + c;
var get = ((Func<int, int>)Get).Method; var more = ((Func<int, bool>)More).Method; var less = ((Func<int, bool>)Less).Method; var show = ((Func<int, int, int, int>)Show).Method;

var one = new DynamicMethod("One", typeof(int), [typeof(int), typeof(bool), typeof(bool)], typeof(object).Module, true);
{
    var g = one.GetILGenerator(); var t = g.DeclareLocal(typeof(int));
    Label then = g.DefineLabel(), q = g.DefineLabel(), j = g.DefineLabel(), other = g.DefineLabel(), end = g.DefineLabel();
    g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Call, get);
    g.Emit(OpCodes.Ldarg_1); g.Emit(OpCodes.Brtrue, then);
    g.Emit(OpCodes.Stloc, t); g.Emit(OpCodes.Ldloc, t);
    g.Emit(OpCodes.Ldarg_2); g.Emit(OpCodes.Brtrue, q);
    g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Call, less); g.Emit(OpCodes.Br, j);
    g.MarkLabel(q); g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Call, more);
    g.MarkLabel(j); g.Emit(OpCodes.Brfalse, other);
    g.MarkLabel(then); g.Emit(OpCodes.Ldc_I4_1); g.Emit(OpCodes.Br, end);
    g.MarkLabel(other); g.Emit(OpCodes.Ldc_I4_2);
    g.MarkLabel(end); g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Ldc_I4_1); g.Emit(OpCodes.Add); g.Emit(OpCodes.Call, get); g.Emit(OpCodes.Call, show); g.Emit(OpCodes.Ret);
}
var two = new DynamicMethod("Two", typeof(int), [typeof(int)], typeof(object).Module, true);
{
    var g = two.GetILGenerator(); Label l = g.DefineLabel(), m = g.DefineLabel(), k = g.DefineLabel();
    g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Call, more); g.Emit(OpCodes.Brtrue, l);
    g.MarkLabel(l); g.Emit(OpCodes.Br, m);
    g.MarkLabel(k); g.Emit(OpCodes.Ldc_I4_5); g.Emit(OpCodes.Ret);
    g.MarkLabel(m); g.Emit(OpCodes.Ldarg_0); g.Emit(OpCodes.Ldc_I4, 100000); g.Emit(OpCodes.Beq, k); g.Emit(OpCodes.Ldc_I4_7); g.Emit(OpCodes.Ret);
}
var f = one.CreateDelegate<Func<int, bool, bool, int>>(); var h = two.CreateDelegate<Func<int, int>>();
int w1 = 0, w2 = 0;
for (int i = 0; i < 5000; i++)
{
    bool a = i % 3 == 0, p = i % 2 == 0; int c = a || (p ? More(i) : Less(i)) ? 1 : 2;
    int want = Show(Get(i), c, Get(i + 1));
    int got = f(i, a, p); if (got != want && w1++ < 3) Console.WriteLine($"one {i}: {got}, not {want}");
    got = h(i); if (got != 7 && w2++ < 3) Console.WriteLine($"two {i}: {got}, not 7");
}
Console.WriteLine($"wrong: {w1} {w2}");
