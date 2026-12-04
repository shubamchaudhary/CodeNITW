# OOP and Exceptions

## 1. Objects, references and pass by value

```java
class Car { String color; int speed; }
Car c = new Car();
Car d = c;
```

How many cars exist? One. `c` and `d` are not cars. They are **references**: two variables
holding the same address.

```mermaid
flowchart LR
  subgraph Stack
    c["c"]
    d["d"]
  end
  subgraph Heap
    o["Car object<br/>color = null<br/>speed = 0"]
  end
  c --> o
  d --> o
```

- `d.speed = 80`, then `c.speed` reads `80`. Same object.
- `d = new Car()` moves only `d`. `c` still points to the old car.
- `new` does three things: allocate heap memory, set default values (`0`, `false`, `null`),
  run the constructor.
- `==` on objects compares addresses. `equals` compares content (when the class overrides it).
  `"a" == new String("a")` is false, `.equals` is true.

### Is Java pass by value or pass by reference?

Always by value. For an object, the value that gets copied is the reference.

```java
void change(StringBuilder s) {
  s.append("!");                  // follows the copied address -> caller sees it
  s = new StringBuilder("new");   // moves only the local copy
}
change(sb);    // sb was "hi", now prints "hi!"
```

Say it like this: "Java is always pass by value. For objects the copied value is the reference,
so a method can change the object but cannot change which object the caller points to."

## 2. The four pillars, overloading and overriding

```java
interface Payment { void pay(int amt); }
class UpiPayment implements Payment {
  private int dailyLimit = 50000;
  public void pay(int amt) { /* checks limit, calls bank */ }
}
Payment p = new UpiPayment();
p.pay(100);
```

- **Encapsulation:** `dailyLimit` is private. Only `UpiPayment`'s own methods touch it.
- **Abstraction:** the caller sees `Payment.pay`, not how UPI works.
- **Inheritance:** `UpiPayment` is-a `Payment`.
- **Polymorphism:** `p.pay(100)` runs UPI's code. Swap in `CardPayment` and the caller does not
  change a line.

The usual follow-up: "encapsulation and abstraction both hide something, so what is the
difference?"
- Encapsulation hides **data**, to protect it. A `BankAccount` has a private `balance` and only a
  `deposit()` that rejects negative amounts. No setter, so no way to break the rule.
- Abstraction hides **implementation**. You code against `List` and do not care whether it is an
  `ArrayList` or a `LinkedList`.

Say it like this: "Encapsulation is hiding data to protect it. Abstraction is hiding
implementation to reduce what the caller must know."

Access modifiers: `private` (same class), none (same package), `protected` (same package +
subclasses), `public` (everywhere).

Casting: `Animal a = new Dog()` (upcast) is always safe. `(Dog) a` (downcast) is checked at
runtime and throws `ClassCastException` when the object is not really a Dog. Check with
`a instanceof Dog dog` first.

### Polymorphism in practice: overloading and overriding

Polymorphism comes in two kinds: compile-time (overloading) and runtime (overriding).

**Overloading:** same name, different parameters, in the same class. The **compiler** picks the
method from the argument types, so it is compile-time polymorphism.
- Return type alone does not count.
- When several fit: exact or widening first, then boxing, then varargs.
  `f(long)` and `f(Integer)`, call `f(5)` -> `f(long)`.
- Also asked: can `main` be overloaded? Yes, but the JVM only starts from
  `public static void main(String[] args)`. Can static methods be overloaded? Yes.

**Overriding:** a child replaces a parent's instance method with the same signature. The **JVM**
picks the body at runtime, from the real object.

```mermaid
flowchart LR
  A["Animal a = new Dog();<br/>a.sound();"] --> B["Compile time:<br/>Animal has sound()?<br/>yes, allowed"]
  B --> C["Runtime:<br/>real object<br/>is a Dog"]
  C --> D["Dog.sound() runs"]
```

Override rules (all so that code written for the parent still works with any child):
- access can stay or widen, never narrow,
- return type same or a subtype,
- no new or broader checked exceptions,
- use `@Override`, so a typo fails at compile time.

What cannot be overridden: `static` (a same-name static in the child **hides** it, and the
reference type decides which runs), `private` (not inherited), `final`, and constructors. Fields
are never overridden either.

Say it like this: "Overloading is chosen by the compiler from argument types. Overriding is
chosen by the JVM from the real object at runtime. Static, private and final methods are not
overridden."

## 3. Abstract class vs interface, and multiple inheritance

**Abstract class:** a partly built class. Cannot be instantiated. Can have fields, constructors,
and both abstract and normal methods.

```java
abstract class Shape {
  String name;
  Shape(String n) { name = n; }        // yes, abstract classes have constructors
  abstract double area();
  void print() { System.out.println(name + " " + area()); }
}
```

**Interface:** a contract. Fields are always `public static final`. Methods are `public abstract`
unless they are `default` (Java 8, with a body), `static` (Java 8) or `private` (Java 9). No
constructors, no instance state. A class can implement many.

```java
interface Greeter {
    String name();                                      // abstract
    default String greet() { return "Hi " + name(); }   // default: implementers get it for free
    static Greeter of(String n) { return () -> n; }     // static: called as Greeter.of(...)
}
Greeter.of("Ravi").greet();   // "Hi Ravi"
```

Why `default` methods exist: to add methods to old interfaces without breaking every class that
implements them. That is how `List.sort`, `Iterable.forEach` and `Collection.stream()` were added
in Java 8.

### Why a class has one parent: the diamond

```java
class Animal { void eat() {} }
class Dog extends Animal { void bark() {} }
```

A class extends exactly one class. Why not two?

```mermaid
flowchart TD
  A["class A<br/>hello()"] --> B["class B<br/>overrides hello()"]
  A --> C["class C<br/>overrides hello()"]
  B --> D["class D extends B, C<br/>hello() from B or C?"]
  C --> D
```

D would get two `hello()` bodies and no way to choose. This is the **diamond problem**, and
Java avoids it by refusing multiple class parents.

Interfaces are allowed to be multiple, because they hold no instance state. If two interfaces
bring the same default method, the compiler makes you pick: override it, and call one of them
with `X.super.hello()` if you want its body.

```java
interface I1 { default String hello() { return "I1"; } }
interface I2 { default String hello() { return "I2"; } }
class C implements I1, I2 {
    public String hello() { return I1.super.hello(); }   // without this: compile error
}
```

The resolution rules, in order:
1. A class method always wins. `class C extends P implements I`, where both `P` and `I` have `hello()`: `new C().hello()` runs `P`'s.
2. Otherwise the more specific interface wins. `interface B extends A`, both define `hello()`: `B`'s runs.
3. Otherwise the class must override. Without it: `class C inherits unrelated defaults for hello() from types I1 and I2`.

Two more cases: one default and one abstract method with the same signature still force an override (`C is not abstract and does not override abstract method hello() in I2`). Static interface methods are not inherited at all: `I.help()` works, `C.help()` does not compile.

Say it like this: "Java allows single inheritance of classes to avoid the diamond problem, and
multiple inheritance of type through interfaces."

### Which to pick

Answer with intent, not a syntax list:
- Abstract class when the subclasses are one family that shares state or code, for example a
  `Report` with a fixed `generate()` that calls abstract `load()` and `format()`.
- Interface when you describe a capability that unrelated classes can have (`Comparable`,
  `Runnable`), when a class needs several types, or when callers should depend on a contract so
  the implementation can be swapped. That is how Spring injects a `PaymentGateway`.

Say it like this: "An interface says what a thing can do, an abstract class says what a family
of things shares. I start with an interface and add an abstract class only when implementations
repeat code."

## 4. Composition over inheritance, and SOLID

Take the JDK's own `Stack`. A stack has one rule: you only touch the **top** (push and pop).

**Inheritance version (how the JDK built it).** `Vector` is an old resizable list, like
`ArrayList`. `Stack` was written as `class Stack<E> extends Vector<E>`, so every Stack **is** a
Vector and inherits all of Vector's list methods:

```java
Stack<Integer> s = new Stack<>();
s.push(1); s.push(2);
s.insertElementAt(99, 0);   // compiles: inherited from Vector, puts 99 at the BOTTOM
s.get(0);                   // compiles: reads the bottom
```

Nothing stops callers from breaking the stack rule, because the methods came for free with
`extends`.

**Composition version.** Do not extend anything. Keep the storage in a **private field** and
write only the methods a stack should have:

```java
class BetterStack<T> {
  private final Deque<T> items = new ArrayDeque<>();   // hidden storage
  void push(T t) { items.push(t); }                     // pass the call through
  T pop() { return items.pop(); }
}

BetterStack<Integer> b = new BetterStack<>();
b.push(1); b.push(2);
b.insertElementAt(99, 0);   // does not compile: BetterStack has no such method
```

Any storage works (even a private `ArrayList`); what matters is that it is **private**, so
callers only see `push` and `pop`.

```mermaid
flowchart LR
  subgraph I["Inheritance"]
    S["Stack"] -->|"extends"| V["Vector"]
    S --> SA["callers see push, pop,<br/>insertElementAt, get,<br/>remove ... everything"]
  end
  subgraph C["Composition"]
    B["BetterStack"] -->|"has a private"| D["ArrayDeque"]
    B --> BA["callers see<br/>push, pop only"]
  end
```

Why prefer composition: inheritance exposes the parent's whole API, ties the child to the
parent's internals, and is fixed at compile time. A composed part can be swapped (inject a
different `Engine`).

INHERITANCE IS A RELATIONSHIP(DOG IS AN ANIMAL) WHILE COMPOSITION IS HAS A RELATIONSHIP(CAR HAS A ENGINE)

Say it like this: "Is-a means inheritance, has-a means composition. I prefer composition because
inheritance couples the child to the parent's internals and exposes its whole API."

Also asked, the three kinds of has-a: **association** is any link between two classes (a teacher teaches students). **Aggregation** is a weak has-a: the part lives on its own (a team has players, and the players exist without the team). **Composition** is a strong has-a: the part belongs to the whole and dies with it (a house has rooms).

**SOLID**, one example each:
- **S:** one reason to change. An `OrderService` that prices, saves and emails should be split.
- **O:** open for extension, closed for modification. Add a `FestivalDiscount` class instead of editing a growing `if`/`else` chain.
- **L:** a child must work wherever the parent works. `Square extends Rectangle` breaks it,
  because setting the width also changes the height.
- **I:** small interfaces. A `Robot` should not be forced to implement `eat()`.
- **D:** depend on an interface. `OrderService(PaymentGateway g)`, not `new StripeGateway()`
  inside. Spring's dependency injection supplies the object.

## 5. The Object class, constructors, static and final

Every class extends `Object`, so every object has `equals()`, `hashCode()`, `toString()` and `getClass()`. Override `equals` and `hashCode` together:

Rule: **if `a.equals(b)`, then `a.hashCode() == b.hashCode()`.** The reverse is not required
(that is a collision). Override both, using the same fields.

### Constructors

- Same name as the class, no return type.
- The constructor does not create the object. `new` allocates it. The constructor initializes it.
- The compiler adds a no-arg constructor **only if you write none**. Write `Dog(String n)` and
  `new Dog()` stops compiling.
- If the parent has no no-arg constructor, the child must call `super(args)` itself.
- `this(...)` calls another constructor of the same class. `super(...)` calls the parent's. Only
  one of them, as the first statement.
- Constructors are not inherited and cannot be overridden. They can be overloaded and can be
  `private` (singletons, factory methods).

### What runs first?

Parent `P` calls `init()` from its constructor. Child `C` overrides `init()` and has
`int x = 5`. What does `new C()` do?

```mermaid
flowchart TB
  subgraph L["Once per class, on first use"]
    S1["1. parent static blocks"] --> S2["2. child static blocks"]
  end
  subgraph O["Every new C()"]
    O3["3. parent fields<br/>and init blocks"] --> O4["4. parent constructor"]
    O4 --> O4a["4a. calls init():<br/>child version runs,<br/>sees x = 0"]
    O4a --> O5["5. child fields<br/>x = 5"]
    O5 --> O6["6. child constructor"]
  end
  S2 --> O3
```

- Steps 1 and 2 run **once**, when the class is first used. A second `new C()` starts at step 3.
- Step 4a is the trap. The object is already a `C`, so the child's `init()` runs. But child
  fields are set only in step 5, so it sees `x = 0`. Never call an overridable method from a
  constructor.

Say it like this: "Static blocks run once per class, parent first. Then for each object, the
parent is fully built before the child's fields and constructor run."

### static and final

- **static:** belongs to the class, one copy shared by all objects. Static methods cannot use
  `this`. A static block runs once, when the class is loaded. `main` is static so the JVM can call it without creating an object.
- **final:** variable assigned once (a `final List` can still `add`; only the reference is
  fixed), method cannot be overridden, class cannot be extended.

**final vs finally vs finalize:** `final` is a modifier. `finally` is the block after try that always runs. `finalize()` was a garbage-collector hook that ran at an unknown time or never; it is deprecated, and try-with-resources replaces it.

## 6. Exceptions

### Exception hierarchy, checked vs unchecked

Both kinds are thrown **at runtime**. The only difference is whether the **compiler checks** that
you dealt with the exception.

**Checked:** the compiler forces you to handle it before the code compiles.

```java
String read() {
  return Files.readString(Path.of("orders.csv"));
}
// compile error: unreported exception IOException; must be caught or declared to be thrown
```

You must pick one of two fixes:

```java
// 1. handle it here
try { return Files.readString(Path.of("orders.csv")); }
catch (IOException e) { return ""; }

// 2. pass the decision to your caller
String read() throws IOException { ... }
```

**Unchecked:** the compiler does not care. The code compiles, and fails only when it runs.

```java
int qty = Integer.parseInt("12x");   // compiles fine, throws NumberFormatException at runtime
```

You still **can** catch an unchecked exception. You are just not forced to.

Correction: "checked = compile-time exception, unchecked = runtime exception" is wrong. Every
exception happens at runtime. "Checked" only means the compiler checked that you handled it.

```mermaid
flowchart TD
  T["Throwable"]:::chk --> X["Exception"]:::chk
  T --> E["Error"]:::unc
  X --> IO["IOException<br/>SQLException<br/>InterruptedException"]:::chk
  X --> R["RuntimeException"]:::unc
  R --> NPE["NullPointerException<br/>IllegalArgumentException<br/>NumberFormatException"]:::unc
  E --> OOM["OutOfMemoryError<br/>StackOverflowError"]:::unc
  classDef chk fill:#fde2e2,stroke:#c0392b,color:#000
  classDef unc fill:#dff3e4,stroke:#27ae60,color:#000
```

Red = checked. Green = unchecked.

There are only two unchecked branches: **`RuntimeException` and everything under it**, and
**`Error` and everything under it**. Everything else is checked.

The trap: `RuntimeException` is itself a child of `Exception`. So "everything under Exception is
checked" is false. One branch of Exception is unchecked.

To classify any exception, walk up its parents:

```mermaid
flowchart LR
  A["Start at the<br/>exception class"] --> B{"Meets RuntimeException<br/>or Error on the<br/>way up?"}
  B -->|yes| U["Unchecked"]
  B -->|"no, reaches<br/>Throwable"| C["Checked"]
```

- `FileNotFoundException -> IOException -> Exception -> Throwable`: checked.
- `NumberFormatException -> IllegalArgumentException -> RuntimeException`: unchecked.
- Your own `class OrderNotFoundException extends RuntimeException`: unchecked. Change it to
  `extends Exception` and it becomes checked. The parent you pick decides.

Why Java splits them:
- **Checked** = a failure outside your code that the caller can **react** to. The file is
  missing, so ask for another path. The network is down, so retry later. Java forces you to
  think about it.
- **Unchecked** = a **bug** in your code (a null, a bad index, a bad argument). You fix the code,
  you do not catch it everywhere. `Error` is the JVM itself failing (out of memory), which you
  cannot fix at runtime either.

Also asked: `ClassNotFoundException` vs `NoClassDefFoundError`. The first is a checked exception from a failed lookup by name (`Class.forName`). The second is an `Error`: the class existed at compile time but is missing or broken at runtime.

### throw, throws and custom exceptions

- `throw` is a statement that throws one exception object, right now: `throw new OrderNotFoundException(id);`
- `throws` is part of a method signature. It declares the checked exceptions the method may pass to its caller: `String read() throws IOException`.

A custom exception extends `RuntimeException` (unchecked), unless the caller can really recover. Give it the ids needed to debug, and keep the cause when you wrap another exception:

```java
public class OrderNotFoundException extends RuntimeException {
    public OrderNotFoundException(long id) { super("Order " + id + " not found"); }
    public OrderNotFoundException(long id, Throwable cause) { super("Order " + id + " not found", cause); }
}
```

Make one type per way the caller reacts (not found -> 404, conflict -> 409), not one per class.

How an exception travels:
- An uncaught exception goes up the call stack, frame by frame, until a `catch` matches. When none does, the thread prints the trace and dies. In a web app, the framework returns 500.
- When wrapping, always pass the original as the **cause**: `throw new OrderProcessingException("Processing failed for order " + id, e);`. It prints as `Caused by: ...` in the trace. Dropping `e` loses the real reason.
- When a library hands you a checked exception you cannot handle, wrap it the same way: `catch (IOException e) { throw new UncheckedIOException("could not read orders", e); }`
- Log or rethrow, not both. Log once at the boundary.

### try, catch, finally: the traps

- Catch the specific exception before the general one, or it does not compile.
- One `catch` can take several types: `catch (IOException | SQLException e)`.
- `finally` always runs, except on `System.exit()`, a JVM crash, or a thread that never gets there.

The output questions:

```java
// 1. returns 1
int x = 1; try { return x; } finally { x = 2; }

// 2. returns "hi!"
StringBuilder sb = new StringBuilder("hi");
try { return sb; } finally { sb.append("!"); }

// 3. returns -1, and the exception is lost
try { throw new RuntimeException("lost"); } finally { return -1; }
```

```mermaid
flowchart LR
  A["return x<br/>x is 1"] --> B["value 1<br/>saved aside"]
  B --> C["finally runs<br/>x becomes 2"]
  C --> D["method returns<br/>saved 1"]
```

- Trap 1: the return value is saved before finally runs.
- Trap 2: the saved value is a reference, so finally can still change the object.
- Trap 3: a `return` or `throw` in finally replaces the pending exception. Never do it.

Say it like this: "The return value is saved before finally runs, and I never return or throw
from finally, because it replaces the pending result or exception."

### try-with-resources

```java
try (Conn db = open("db"); Conn file = open("file")) {
  ...
}
```

Resources (anything `AutoCloseable`) close automatically, in **reverse order**, even if the body
throws. If both the body and a `close()` fail:

```mermaid
flowchart TD
  A["body throws<br/>body failed"] --> B["close file<br/>throws close failed"]
  B --> C["close failed attached<br/>to body failed<br/>as suppressed"]
  C --> D["close db"]
  D --> E["catch receives<br/>body failed"]
```

The real error survives, and `e.getSuppressed()` holds the close error. With a hand-written
`finally { c.close(); }`, the close error would **replace** the real one.

Say it like this: "Try-with-resources closes in reverse order and keeps the original exception,
attaching close failures as suppressed."

### Exceptions in a Spring service

Throw **unchecked** domain exceptions, such as `OrderNotFoundException`:
- The middle layers cannot fix a missing order, so forcing every layer to write `throws` only adds noise.
- One global handler (`@RestControllerAdvice`) turns them into HTTP status codes.
- `@Transactional` rolls back on unchecked exceptions:
  - A **checked exception commits** by default. Fix: `@Transactional(rollbackFor = Exception.class)`.
  - Catching the exception inside the method and returning normally also commits.

Say it like this: "Spring rolls back on unchecked exceptions by default but commits on checked
ones. I throw unchecked domain exceptions and map them in one @RestControllerAdvice."

### Exceptions in thread pools

- `execute(task)`: an exception prints its stack trace and kills that worker thread.
- `submit(task)`: the exception is stored in the `Future`, and nothing is printed. It shows up only when someone calls `future.get()`, wrapped in an `ExecutionException`. Nobody calls `get()`, nobody ever sees it.
- `scheduleAtFixedRate`: one exception silently stops every later run. Wrap the body in try/catch.
- `CompletableFuture`: handle failures with `exceptionally(e -> fallback)`. The error usually arrives wrapped in a `CompletionException`, so read `e.getCause()`.

### Quick ones

- **InterruptedException:** do not swallow it. Restore the flag with `Thread.currentThread().interrupt()`, or stop the work.
- Throwing is expensive (the stack trace is built), so never use exceptions for normal control flow.

**Before the next part:** from memory, draw the initialization order (section 5) and the
exception hierarchy with its two unchecked branches. Then write the results of the three finally traps.
