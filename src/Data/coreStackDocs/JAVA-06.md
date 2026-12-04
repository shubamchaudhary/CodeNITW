# Singletons, Strings and Immutability

## 1. A thread-safe, lazy Singleton

A **singleton** is a class that has exactly one instance, shared by the whole program: a configuration, a cache, a registry. The constructor is `private`, so no other class can call `new`, and a static method hands out the one instance. **Lazy** means the instance is created on the first call, not when the class loads.

The naive lazy version is not thread-safe:

```java
// Broken: two threads can both see null and create two instances
public static Config get() {
    if (instance == null) instance = new Config();
    return instance;
}
```

Making the whole method `synchronized` fixes it, but every call then takes a lock forever, even after the instance exists. **Double-checked locking** takes the lock only while creating it:

```java
public final class Config {
    private static volatile Config instance;      // volatile is essential
    private Config() { }

    public static Config get() {
        if (instance == null) {                    // 1st check, no lock
            synchronized (Config.class) {
                if (instance == null) {            // 2nd check, with the lock
                    instance = new Config();
                }
            }
        }
        return instance;
    }
}
```

Why the second check: another thread may have created the instance while this one waited for the lock.

Why `volatile`: `instance = new Config()` is three steps: allocate memory, run the constructor, assign the reference to the field. Without `volatile`, the JIT compiler or the CPU may **reorder** them and publish the reference before the constructor finishes.

```mermaid
flowchart LR
    A1["Thread A:<br/>1. allocate"] --> A2["Thread A:<br/>3. assign instance<br/>(reordered early)"]
    A2 --> B1["Thread B:<br/>1st check sees<br/>instance != null"]
    B1 --> B2["Thread B uses a<br/>half-built Config"]
    A2 --> A3["Thread A:<br/>2. run constructor<br/>(too late)"]
```

1. Thread A allocates the object and, reordered, assigns it to `instance` before running the constructor.
2. Thread B does the first check without a lock, sees a non-null `instance`, and returns it.
3. Thread B reads fields the constructor has not set yet: nulls and zeros, a rare and nasty bug.
4. `volatile` forbids this reordering: everything the constructor wrote **happens before** the volatile write, and any thread that reads the field sees the finished object.

Simpler options that are already thread-safe:
- **Eager**: `private static final Config INSTANCE = new Config();` Class initialisation is thread-safe; not lazy.
- **Holder idiom**: a nested `private static class Holder { static final Config I = new Config(); }`, returned by `get()`. The JVM loads `Holder` only on the first `get()`, so it is lazy, with no lock and no `volatile`.
- **Enum**: `enum Config { INSTANCE; }` Thread-safe and safe from reflection and serialization; recommended by Effective Java.

In a Spring application, beans are singletons per container by default, so you rarely hand-write one. Also asked: a Spring singleton is not the same thing. The pattern gives one instance per class (per class loader), enforced by the class itself. Spring gives one instance per bean definition per container: the class keeps a normal constructor, and two bean definitions of the same class give two instances.

Say it like this: "Double-checked locking checks without a lock, then locks and checks again; the field must be volatile because creating an object is allocate, construct, publish, and without volatile the publish can be reordered before construction, so another thread could see a half-built object. The holder idiom or an enum is simpler."

### How a Singleton gets broken

- **Reflection**: `Constructor.setAccessible(true)` calls the private constructor and creates a second instance. Defence: throw from the constructor if an instance already exists.
- **Serialization**: deserializing creates a new object. Defence: add `private Object readResolve() { return INSTANCE; }` so the deserialized copy is replaced by the real one.
- **Cloning**: if the class (or a parent) is `Cloneable`, `clone()` copies it. Defence: do not implement `Cloneable`, or override `clone()` to throw.
- **Several class loaders** (application servers, plugins) each load the class and get their own instance.

An **enum** singleton is immune to the first three: the JVM forbids reflective creation of enum constants, and serialization maps enum constants back to the existing instance.

Say it like this: "Reflection, serialization and cloning can each create a second instance; I guard with a constructor check, readResolve and no Cloneable, or simply use an enum, which the JVM protects from all three."

## 2. Strings: the pool, immutability and StringBuilder

A `String` is an immutable sequence of characters. Two facts explain almost every String question: literals are shared through the **String pool**, and `==` on objects compares **references** (are these the same object?), not contents.

Where Strings live:
- A **string literal** such as `"ADMIN"` goes into the **String pool**, a table of unique strings kept on the heap (since Java 7). Every literal `"ADMIN"` in the program refers to that one pooled object.
- `new String("ADMIN")`, and strings built at runtime (read from a request, concatenated in a loop), are **new objects outside the pool**.
- `s.intern()` returns the pooled copy of `s`, adding it if it is not there yet.

```mermaid
flowchart LR
    A["String a = 'ADMIN'"] --> P["'ADMIN'<br/>in the String pool"]
    B["String b = 'ADMIN'"] --> P
    C["String c =<br/>new String('ADMIN')"] --> N["'ADMIN'<br/>a separate object"]
```

1. `a` and `b` are the same literal, so both point at the one pooled object: `a == b` is true.
2. `c` is a new object with the same text: `a == c` is false, `a.equals(c)` is true.

So `String s = new String("abc")` creates up to **two** objects: the literal `"abc"` in the pool (only if it is not already there) and a new `String` on the heap, which is the one `s` points to.

```java
String role = request.getParameter("role");    // "ADMIN", built at runtime
if (role == "ADMIN") { ... }                    // false: a different object
if ("ADMIN".equals(role)) { ... }               // true; literal first: no NullPointerException if role is null
```

Always compare Strings with `equals` (or `equalsIgnoreCase`). `==` only works by accident, when both happen to be pooled. Call `intern()` rarely: only to save memory when millions of runtime strings repeat a few values, never to make `==` work.

Say it like this: "String literals are stored once in the String pool and shared; `new String` and runtime strings are separate objects, so I compare Strings with `equals`, never `==`."

### Why Strings are immutable

Sharing one pooled `"ADMIN"` between every class in the program is only safe because nobody can change it. A `String` cannot be modified after creation: methods like `toUpperCase()` or `replace()` return a **new** String.

Four reasons, each a real benefit:
- **The pool**: one object can be shared by the whole program. If Strings were mutable, one class could change `"ADMIN"` to `"GUEST"` for everyone.
- **Security**: a value is checked, then used (a file path, a URL, a class name, a database user). If it could change between the check and the use, the check would mean nothing.
- **Hashing**: a String caches its `hashCode` after the first call, and a String key can never change after being put into a `HashMap`, so it never ends up in the wrong bucket. Strings are the ideal map key.
- **Thread safety**: immutable objects can be shared across threads with no locking.

Correction: "immutable means `final`." The `String` class is `final` (so nobody can subclass it and add mutable behaviour), but immutability comes from having no methods that change its state. A `final` variable only means the variable cannot point to another object.

Also asked: why keep a password in a `char[]` rather than a `String`? A String cannot be wiped: it stays in memory until garbage collection and can end up in a heap dump, and printing it by mistake logs the plain text. A `char[]` can be overwritten as soon as it has been checked (`Arrays.fill(password, '\0')`), and printing it shows only a reference. That is why Swing's `JPasswordField.getPassword()` returns a `char[]`.

Say it like this: "Strings are immutable so the pool can share them safely, a checked value can't change after the check, the hash code can be cached and keys never drift, and they are thread-safe for free."

### String vs StringBuilder vs StringBuffer

Because a String cannot change, each `+=` creates a new String and copies all the characters built so far into it. For n lines that is about n*n/2 character copies: O(n^2). With 50,000 lines it takes seconds and creates 50,000 throwaway objects.

```java
// Slow: copies everything built so far, every time
String report = "";
for (String line : lines) report += line + "\n";

// Fast: one growable buffer
StringBuilder sb = new StringBuilder();
for (String line : lines) sb.append(line).append('\n');
String result = sb.toString();
```

- **String**: immutable. Fine for values that do not change, and for a single expression like `a + ":" + b` (the compiler turns it into one efficient concatenation).
- **StringBuilder**: mutable, not synchronised, fast. Use it for building strings in loops. This is almost always the right choice.
- **StringBuffer**: the same as StringBuilder but every method is `synchronized`. From Java 1.0; rarely needed, because a string being built is almost never shared between threads.

Say it like this: "String is immutable, so concatenating in a loop is quadratic; I build strings with StringBuilder, which is unsynchronised and fast, and StringBuffer is the old synchronised version I almost never need."

### The same trap with wrappers: autoboxing and the Integer cache

**Autoboxing** converts between primitives and their wrapper objects automatically: `Integer x = 5` calls `Integer.valueOf(5)`; `int y = x` calls `x.intValue()`.

`Integer.valueOf` keeps a cache of `Integer` objects for -128 to 127, so boxed values in that range are shared, the way pooled literals are:

```java
Integer a = 127, b = 127;
a == b;            // true: both from the cache
Integer c = 128, d = 128;
c == d;            // false: two different objects
c.equals(d);       // true
```

Three traps:
- `==` on wrappers compares references. It works for small values by accident and fails above 127. Compare with `equals`, or unbox first.
- Unboxing `null` throws `NullPointerException`: `int n = map.get("missing");` fails on a line that looks safe.
- Boxing in a hot loop creates an object per iteration. `Long sum = 0L; for (...) sum += i;` makes millions of `Long`s; use the primitive `long`.

`Long`, `Short`, `Byte` and `Character` (0 to 127) have similar caches; `Double` and `Float` do not.

Say it like this: "Autoboxing calls valueOf, which caches -128 to 127, so == on Integers works by accident only for small values; I compare wrappers with equals, watch for unboxing null, and use primitives in hot loops."

## 3. Immutable classes, and shallow vs deep copy

An **immutable object** cannot change after it is built. `String` is the JDK's best-known example, and you write your own the same way. The payoff is the same as for String: it can be shared between threads with no locks, used safely as a map key, and passed to any code without that code changing it behind your back.

`final` fields alone are not enough:

```java
// Broken: looks immutable, isn't
public final class Order {
    private final List<String> items;
    public Order(List<String> items) { this.items = items; }      // keeps the caller's list
    public List<String> items() { return items; }                  // hands out the same list
}
```

`final` stops `items` pointing to another list, but anyone holding the list can still change it.

The five rules:
1. Make the class `final`, so a subclass cannot add mutable state.
2. Make every field `private final`.
3. **Copy mutable inputs** in the constructor.
4. Provide no setters; "changes" return a new object.
5. **Never hand out a mutable field**: return a copy or an unmodifiable view.

```java
// Fixed
public final class Order {
    private final String id;
    private final List<String> items;

    public Order(String id, List<String> items) {
        this.id = id;
        this.items = List.copyOf(items);      // rule 3: an unmodifiable copy
    }
    public String id() { return id; }
    public List<String> items() { return items; }   // rule 5: already unmodifiable
    public Order withItem(String item) {             // rule 4: a new object
        var next = new ArrayList<>(items);
        next.add(item);
        return new Order(id, next);
    }
}
```

`List.copyOf` makes an unmodifiable copy, so it covers rules 3 and 5 at once.

Correction: "a record is fully immutable." A record's fields cannot be reassigned, but it is only **shallowly** immutable: a `List` component can still be changed by whoever else holds it. Copy it in the compact constructor:

```java
public record Order(String id, List<String> items) {
    public Order { items = List.copyOf(items); }
}
```

Say it like this: "An immutable class is final, with private final fields, defensive copies in and out, and no setters; a record gives me most of it, but I still copy mutable components like lists."

### Shallow vs deep copy

A **shallow copy** (what `Object.clone()` does by default) creates a new outer object whose fields point to the **same** inner objects. A **deep copy** also copies the mutable objects inside.

```mermaid
flowchart LR
    O["original"] --> L["items list"]
    S["shallow copy"] --> L
    D["deep copy"] --> L2["its own copy<br/>of the list"]
```

Add an item through the shallow copy and the original sees it too; the deep copy is independent. Prefer a copy constructor or a static factory (`Order.copyOf(other)`) to `clone()`, which is awkward (a checked exception, a cast, and easy to leave shallow). With immutable inner objects, a shallow copy is all you need.

Say it like this: "A shallow copy shares the inner objects and a deep copy copies them too. I copy with a constructor or factory rather than clone, and when the inner objects are immutable, shallow is enough."

**Before the next part:** from memory, write the double-checked locking singleton and explain, step by step, what goes wrong without `volatile`; then write an immutable `Order` with a list field, and say what a shallow copy of it would share.
