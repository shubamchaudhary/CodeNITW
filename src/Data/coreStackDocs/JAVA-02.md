# Streams, Lambdas and Functional Interfaces

## 1. What Java 8 added

Java 8 (2014) is the release that changed how everyday Java is written. Its main features:
- **Lambdas and functional interfaces**: behaviour passed around as a value.
- **Method references**: `String::length` as a shorter lambda.
- **Streams**: pipelines such as `filter`, `map` and `collect` over a collection.
- **Optional**: a return type that says "there may be no result".
- **Default and static methods in interfaces.**
- **java.time**: immutable, thread-safe `LocalDate`, `LocalDateTime`, `Instant` and `Duration`, replacing `Date` and `Calendar`.
- **CompletableFuture**: asynchronous steps chained together.

The two interface additions, one line each:
- **Default method**: an interface method with a body. Classes get it for free and can override it.
- **Static method**: a helper method that belongs to the interface. You call it on the interface name.

They were added so that old interfaces could grow without breaking every class that implements them: `Collection.stream()` and `Iterable.forEach` are default methods. If a class gets the same default method from two interfaces, the compiler makes it override the method, and it can call one of them with `A.super.m()`.

## 2. Functional interfaces and lambdas

**Functional interface** = an interface with **exactly one abstract method**. A lambda is an inline implementation of that one method.

```java
@FunctionalInterface
interface Allocator {
    int allocate(int qty);          // the ONE abstract method: no body, just the shape
}
```

Because there is only one abstract method, the compiler already knows its name, its parameter types and its return type. A lambda only has to supply the parameter names and the body:

```java
public int allocate(int qty) { return Math.min(qty, 60); }   // a method...
Allocator a = qty -> Math.min(qty, 60);                       // ...the same body as a lambda
```

Three ways to implement the method (Normal way, Anonymous class and lambda expression):

```java
// 1. A normal class
class Allocate60 implements Allocator {
    public int allocate(int qty) { return Math.min(qty, 60); }
}
Allocator a1 = new Allocate60();

// 2. An anonymous class: no name, written inline (javac still generates a class for it)
Allocator a2 = new Allocator() {
    public int allocate(int qty) { return Math.min(qty, 60); }
};

// 3. A lambda
Allocator a3 = qty -> Math.min(qty, 60);

a3.allocate(70);   // 60, the same for all three
```

What counts as the one abstract method:
- `@FunctionalInterface` is optional. With it, a second abstract method is a compile error (`Allocator is not a functional interface`).
- `default` and `static` methods don't count. Neither do methods `Object` already has. `Comparator` declares two abstract methods, `compare` and `equals`, and still counts, because `equals` comes from `Object`.
- A lambda has **no type of its own**. It takes the type of the variable or parameter it is assigned to, its **target type**. `Object job = () -> {};` does not compile, because `Object` is not a functional interface.

### Lambda vs anonymous class

- **`this`**: inside a lambda, `this` is the enclosing object. Inside an anonymous class, it is the anonymous object itself.
- **Scope**: a lambda has no scope of its own, so its parameter cannot reuse a local variable's name (`int n = 5; IntPredicate p = n -> n > 0;` does not compile). An anonymous class can shadow it.
- **What it can be**: a lambda implements only a functional interface. An anonymous class can implement any interface or extend a class, and can have fields and several methods.
- **Compilation**: an anonymous class becomes its own class file (`Outer$1.class`). A lambda's body becomes a private method of the enclosing class, and `invokedynamic` creates the implementation at run time through `LambdaMetafactory`. A lambda that captures nothing is created once and reused.

### The built-in functional interfaces

**The four functional Interfaces java gives us and we should know**:
1. **Predicate**, `boolean test(T t)`: something in, true/false out. Use it to filter.
2. **Function**, `R apply(T t)`: something in, something else out. Use it to convert.
3. **Consumer**, `void accept(T t)`: something in, nothing out.
4. **Supplier**, `T get()`: nothing in, something out.

```java
Predicate<Integer> isEven = n -> n % 2 == 0;
isEven.test(4);                          // true

Function<String, Integer> length = s -> s.length();
length.apply("hello");                   // 5

Consumer<String> greet = name -> System.out.println("Hi " + name);
greet.accept("Ravi");                    // prints "Hi Ravi"

Supplier<Double> random = () -> Math.random();
random.get();                            // a new number on every call
```

Also name: `BiFunction<T, U, R>` (two in, one out), `UnaryOperator<T>` (T in, T out) and `BinaryOperator<T>` (two T in, one T out, used by `reduce`, for example `Integer::sum`). Primitive versions such as `IntPredicate` and `ToIntFunction` skip boxing. Older interfaces such as `Runnable` and `Callable` also qualify.

**Combining them.** Default methods on these interfaces build new ones: `p.and(q)`, `p.or(q)` and `p.negate()` for predicates, and for functions:

```java
Function<Integer, Integer> plus10 = n -> n + 10;
Function<Integer, Integer> times2 = n -> n * 2;
plus10.andThen(times2).apply(40);    // 100: plus10 first, then times2
plus10.compose(times2).apply(40);    // 90: times2 first, then plus10
```

**Comparable vs Comparator**: why is one functional and the other not?
- Is it annotated? `Comparator` carries `@FunctionalInterface` → `true`. `Comparable` → `false`.
- But `Comparable` has one abstract method, so `Comparable<String> c = s -> 0;` **compiles**.
- The real answer: both qualify by shape. `Comparable` isn't marked, because a class implements it to define its own natural order. It isn't meant to be passed around as behavior. `Comparator` is.

Say it like this: "A functional interface has exactly one abstract method, and a lambda is an inline implementation of it. Unlike an anonymous class, a lambda has no `this` of its own, no class file and no fields; its body compiles to a private method linked with invokedynamic."

## 3. Method references

A **method reference** is a shorter lambda: when a lambda only calls one existing method, you name the method instead.

| Kind | Example | Same as |
|---|---|---|
| Static method | `Integer::parseInt` | `s -> Integer.parseInt(s)` |
| Method of a **specific** object | `System.out::println` | `x -> System.out.println(x)` |
| Method of an **arbitrary** object of a type | `String::length` | `s -> s.length()` |
| Constructor | `ArrayList::new` | `() -> new ArrayList<>()` |

**Kind 1, static method.** Start with a lambda that only calls a static method, then shorten it:

```java
Function<String, Integer> l = s -> Integer.parseInt(s);
Function<String, Integer> r = Integer::parseInt;
```

if we pass "42" to both, both will do the same thing that is returning 42.  :: means "call this method", Integer is the class that owns this method. we did not pass (s) because that will be passed by java from Function<String,Integer>. This can be used in other functional interfaces as well(ofcourse) such as Math.min() will become Math::min; etc

**Kind 2, a specific object's method.** The object is fixed before the call:

```java
String prefix = "Hi ";
Function<String, String> b = x -> prefix.concat(x);   // lambda
Function<String, String> a = prefix::concat;          // method reference: nothing runs yet
a.apply("Ravi");                                      // "Hi Ravi"
```

**Kind 3, an arbitrary object of a type.** The object is the lambda's input:

```java
Function<String, Integer> l = s -> s.length();
Function<String, Integer> r = String::length;
r.apply("hello");   // 5
r.apply("hi");      // 2
```

`String` here is a type, not a variable, so there is no fixed object: on the first call `"hello"` is the object, on the second `"hi"`. That is why it is called arbitrary: any String, decided at call time.

**Kind 4, constructor.** A lambda that only calls `new`:

```java
Supplier<List<String>> s1 = () -> new ArrayList<>();   // lambda
Supplier<List<String>> s2 = ArrayList::new;            // constructor reference
```

The tricky pair is 2 and 3. In `System.out::println`, the object is fixed before the stream runs. In `String::length`, the object is whichever string arrives.

## 4. Lambda rules: captured variables and checked exceptions

### Effectively final

A lambda can use a local variable of the enclosing method only if the variable is **effectively final**: never changed after it is set (the `final` keyword itself is optional).

```java
int total = 0;
numbers.forEach(n -> total += n);
// error: local variables referenced from a lambda expression must be final or effectively final
```

**Why:** the lambda gets a **copy** of the value. You can see it in the bytecode (`javap`): a lambda that uses a local `int qty` compiles to `private static Integer lambda$main$2(int)`. The value is passed in as a parameter. If the local could change later, the copy would be stale, and a lambda running on another thread could race with it. So Java forbids the change.

- Reading effectively-final locals is fine. Changing fields (through `this`) compiles, but it is shared mutable state.
- Do not work around it with an `AtomicInteger` or an `int[1]`. Ask the stream for the answer: `numbers.stream().mapToInt(Integer::intValue).sum()`.

### Checked exceptions inside a lambda

- **Problem**: a method that throws IOException can't be called directly inside map(...). You get a compile error.
- **Why**: Function.apply doesn't declare any checked exception.
- **Fix**: catch it inside the lambda and rethrow an unchecked one.

```java
paths.stream().map(p -> {
    try { return Files.readString(p); }
    catch (IOException e) { throw new UncheckedIOException(e); }
}).toList();
```

An exception stops the whole pipeline, with no partial result. When the wrapping gets messy, a plain loop is clearer.

## 5. How a stream runs

A **stream** is a pipeline of operations over a source (a collection, an array, a generator). It stores nothing: it pulls elements from the source, passes each one through the steps and produces a result.

**Stream vs Collection**

| | Collection | Stream |
|---|---|---|
| Holds data? | yes | no, it pulls from a source |
| When work happens | when you call a method (eager) | only when a terminal op runs (lazy) |
| Reuse | any number of times | once |
| Size | finite | can be infinite |
| Changes the source? | `removeIf` edits it | never, `filter` produces new output |
| Iteration | external: your loop drives | internal: the library drives, so it can fuse steps or go parallel |

```mermaid
flowchart LR
    S["source"] --> I["intermediate ops<br/>filter, map, sorted<br/>lazy: each returns<br/>a new Stream"]
    I --> T["terminal op<br/>collect, count,<br/>findFirst:<br/>runs the pipeline"]
```

- **Intermediate:** `filter`, `map`, `flatMap`, `sorted`, `distinct`, `limit`, `skip`, `peek`, `takeWhile`.
- **Terminal:** `collect`, `toList`, `forEach`, `reduce`, `count`, `min`/`max`, `findFirst`/`findAny`, `anyMatch`/`allMatch`/`noneMatch`.

This pipeline prints only three lines:

```java
record Order(String id, int priority) {}
List<Order> orders = List.of(new Order("O1", 2), new Order("O2", 5),
                             new Order("O3", 5), new Order("O4", 1));

orders.stream()
      .filter(o -> { System.out.println("filter " + o.id()); return o.priority() >= 5; })
      .map(o -> { System.out.println("map    " + o.id()); return o.id(); })
      .findFirst();
```

```
filter O1
filter O2
map    O2          O3 and O4 are never touched
```

Without `findFirst`, nothing prints at all. And each order goes through the whole pipeline before the next one starts.

**Why lazy?**
1. **One pass.** The steps are fused, so no in-between lists get built.
2. **Short-circuiting.** `findFirst`, `anyMatch`, `limit` and `takeWhile` stop early.
3. **Infinite streams work.** `Stream.iterate(1, n -> n * 2).limit(5)` gives `[1, 2, 4, 8, 16]`.

**Stateless vs stateful.** `filter` and `map` look at one element at a time. `sorted` and `distinct` have to remember other elements, and `sorted` must see **all** of them before it can pass anything on. Put `sorted` before `findFirst` in the pipeline above and all four orders are read before one comes out.

**Single use.** A stream can be consumed once:

```java
Stream<Order> s = orders.stream();
s.count();   // 4
s.count();   // IllegalStateException: stream has already been operated upon or closed
```

Need it twice? Keep a `Supplier<Stream<Order>> s = orders::stream;` and call `s.get()` each time.

**Leave the source alone while the stream runs.** A change made before the terminal operation is seen; a change made during the run (adding to the list inside its own `forEach`) throws `ConcurrentModificationException`.

**`peek` is for debugging.** Since Java 9, `count()` on a source that knows its size can return the size without running the pipeline, so `orders.stream().peek(System.out::println).count()` prints nothing.

### map vs flatMap

- `map`: one in, one out.
- `flatMap`: one in, a **stream** out, and all those streams get merged into one.

```java
List<String> lines = List.of("to be", "or not");
lines.stream().map(l -> l.split(" "))                       // 2 elements, each a String[]
lines.stream().flatMap(l -> Arrays.stream(l.split(" ")))    // [to, be, or, not]
```

Only `flatMap` works for nested data: batches → orders, orders → order lines, sentences → words.

### Streams vs for loops

- **Keep the loop when** you carry running state (each step depends on what the previous step left), need `break` or `continue`, call code that throws checked exceptions, need indexes or several outputs, or are on a hot path over primitives.
- **Use a stream when** the job is transform, filter, group, aggregate. Then the code reads like the requirement.

"Stop once the running total passes 1000" is the classic loop: a `filter` cannot see a running total, and `total += x` inside a lambda does not compile.

Say it like this: "Intermediate operations only describe the pipeline, and the terminal operation runs it, one element at a time through every step. That gives one pass, short-circuiting and infinite streams. A stream is single use, and flatMap is the one for nested data."

## 6. Collecting results

**Collecting** turns a stream back into a result: a number, a list, a string or a map. The examples use five employees, `record Emp(String name, String dept, int salary)`:

```
Ravi IT 70 | Anu IT 90 | Tej HR 50 | Mia HR 60 | Sam Sales 40
```

**`reduce`: combine everything into one value.**

```java
emps.stream().map(Emp::salary).reduce(0, Integer::sum);   // 310
emps.stream().map(Emp::salary).reduce(Integer::max);      // Optional[90]: no start value, the stream may be empty
```

The start value (the **identity**) must change nothing: 0 for adding. In a parallel stream every chunk starts from it, so a start value of 10 gives 320 sequentially but can give 360 in parallel. The function must also be associative, so the chunks can be combined in any grouping. In real code, `mapToInt(Emp::salary).sum()` is simpler.

`reduce` vs `collect`: `reduce` folds everything into one immutable value (a sum, a max). `collect` fills a mutable container (a List, a Map).

**`toList()` vs `collect(Collectors.toList())`.**

```java
List<String> names = emps.stream().map(Emp::name).toList();   // [Ravi, Anu, Tej, Mia, Sam]
names.add("X");   // UnsupportedOperationException: read-only
```

`toList()` (Java 16) returns an unmodifiable list. `collect(Collectors.toList())` returns an `ArrayList` today, but the docs promise nothing about its type or mutability. If you need to add later, say so: `collect(Collectors.toCollection(ArrayList::new))`.

**`joining`: strings into one string.**

```java
emps.stream().map(Emp::name).collect(joining(", "));   // "Ravi, Anu, Tej, Mia, Sam"
```

**`groupingBy`: put items into buckets by a key.**

```java
emps.stream().collect(groupingBy(Emp::dept));
// {Sales=[Sam], HR=[Tej, Mia], IT=[Ravi, Anu]}
```

A second argument, the **downstream collector**, says what to do with each bucket:

```java
groupingBy(Emp::dept, counting())                          // {Sales=1, HR=2, IT=2}
groupingBy(Emp::dept, summingInt(Emp::salary))             // {Sales=40, HR=110, IT=160}
groupingBy(Emp::dept, averagingInt(Emp::salary))           // {Sales=40.0, HR=55.0, IT=80.0}
groupingBy(Emp::dept, mapping(Emp::name, joining(", ")))   // {Sales=Sam, HR=Tej, Mia, IT=Ravi, Anu}
```

Highest paid per department:

```java
groupingBy(Emp::dept,
    collectingAndThen(maxBy(comparingInt(Emp::salary)), Optional::get))
// {Sales=Sam, HR=Mia, IT=Anu}
```

`maxBy` alone gives `Optional[Mia]`, because it does not know the bucket is not empty. A bucket always has at least one item, so `Optional::get` is safe here.

The result is a `HashMap`, so key order is not fixed. For sorted keys: `groupingBy(Emp::dept, TreeMap::new, counting())` gives `{HR=2, IT=2, Sales=1}`.

**`partitioningBy`: split into two buckets, true and false.**

```java
partitioningBy(e -> e.salary() >= 60)
// {false=[Tej, Sam], true=[Ravi, Anu, Mia]}
```

Both keys always appear, even if empty: `salary > 100` gives `{false=[all 5], true=[]}`. A `groupingBy` on the same condition returns only `{false=[...]}`, so `get(true)` is null.

**`toMap`: one key, one value.**

```java
toMap(Emp::name, Emp::salary)                  // {Ravi=70, Mia=60, Tej=50, Anu=90, Sam=40}
toMap(Emp::dept, Emp::salary)                  // IllegalStateException: Duplicate key IT (attempted merging values 70 and 90)
toMap(Emp::dept, Emp::salary, Integer::sum)    // {Sales=40, HR=110, IT=160}
```

`toMap` refuses to overwrite a repeated key silently. The third argument, the **merge function**, says how to combine the two values. A `null` value throws `NullPointerException`.

### find and match

- Sequential: `findFirst` and `findAny` both return the first match.
- Parallel: `findFirst` must respect encounter order, so the threads have to coordinate. `findAny` takes whichever match any thread finds first. It is cheaper, but the result can change from run to run.
- On an empty stream, `allMatch` is `true` (nothing broke the rule), `anyMatch` is `false` and `noneMatch` is `true`. So "do all orders fit?" answers yes when there are no orders; check for empty first when that matters.

Say it like this: "reduce folds into one value and needs a neutral identity and an associative function; collect fills a container. groupingBy takes a downstream collector for each bucket, partitioningBy always returns both keys, and toMap needs a merge function when keys repeat."

## 7. Parallel streams

**One line:** a parallel stream cuts the data into pieces, works on the pieces on several threads at the same time, then joins the partial answers into one.

```java
list.parallelStream().reduce(0, Integer::sum);   // or list.stream().parallel()
```

**How splitting happens.** Summing 1 to 8 in parallel:

```
               [1 2 3 4 5 6 7 8]               split 8 -> 4 + 4
              /                 \
        [1 2 3 4]             [5 6 7 8]         split 4 -> 2 + 2 (both sides)
         /     \               /     \
      [1 2]   [3 4]         [5 6]   [7 8]       small enough: stop, sum each piece
        3       7             11      15
         \     /               \     /
           10                    26             join 3 + 7, join 11 + 15
              \                 /
                      36                        join 10 + 26
```

- Every source has a **Spliterator** ("split + iterator"). The stream keeps asking it for half of its elements (`trySplit()`).
- It stops when the pieces are small, and it makes **more pieces than threads**, so whoever is free grabs the next piece.
- **Splitting is cheap only if the source can find its middle fast**.
  - `ArrayList`, arrays, `IntStream.range`: middle = index / 2, instant.
  - `LinkedList`: no index, it must walk node by node to cut a piece.
  - `Stream.iterate`: each value depends on the previous one, so it cannot be cut without computing it first.

**Who does the work: ForkJoinPool.**
- **Fork** = split a task into smaller tasks. **Join** = wait for them and combine their results. Parallel streams run on `ForkJoinPool.commonPool()`.
- **Work stealing:** each thread has its own queue of pieces. A thread that finishes early steals pieces from a busy thread's queue, so nobody sits idle.
- **Size:** cores - 1 threads. The thread that started the stream (for example `main`) also works, which makes up the missing one.
- **One pool per JVM**, shared by every parallel stream and every `CompletableFuture.supplyAsync(...)` called without an executor.

**How results are joined.** It depends on the terminal operation:
- `sum`, `reduce`: partial results are combined, which is why the identity must be neutral.
- `toList()`, `collect(...)`: each piece builds its own small list, then the lists are joined **in order**, so the result keeps the source order.
- `forEach`: nothing is joined. Each thread acts as soon as it gets an element, so the order is random. Use `forEachOrdered` if order matters (the threads then wait for each other).

**When parallel helps** (all four should be true):
- **Lots of data with real work per element** (heavy math on a million items).
- **CPU work, not waiting** (no DB or HTTP calls).
- **A source that splits well** (`ArrayList`, array, `IntStream.range`).
- **Independent elements** (no shared variable being changed).

**When parallel hurts**:
- **Small data or cheap work:** splitting, handing off and joining cost more than the work itself.
- **A source that splits badly:** `LinkedList`, `Stream.iterate`.
- **Order-heavy operations:** `limit`, `findFirst`, `sorted` and `forEachOrdered` make the threads coordinate.
- **Shared mutable state:** `forEach(list::add)` into a plain `ArrayList` can lose elements, with no exception. `toList()` is always correct.
- **Blocking I/O:** the most dangerous one in a web app. Every parallel stream in the JVM shares the same few common-pool threads. If one request's parallel stream makes 16 blocking calls of 1 second each, it holds all of them, and an unrelated instant task from another request waits about a second instead of 1 ms. For I/O, use `CompletableFuture` with your own executor, or virtual threads (Java 21).

`parallel()` and `sequential()` are one switch for the **whole** pipeline, and the **last** call wins.

Say it like this: "A parallel stream splits the source with a Spliterator, runs the pieces on the common ForkJoinPool using work stealing, and joins the partial results. It pays off only for large, CPU-heavy, independent work on a source that splits well. In a server I avoid it for I/O, because the common pool is shared by the whole JVM."

## 8. Optional

**One line:** `Optional` is a box that either holds a value or is empty. A method returns it to say "there may be no result", so the caller is forced to handle the empty case.

```java
Optional<String> findUser(int id) {
    return id == 1 ? Optional.of("Ravi") : Optional.empty();
}
findUser(1);   // Optional[Ravi]
findUser(2);   // Optional.empty
```

Streams return one too: `findFirst`, `findAny`, `max`, `min`, and `reduce` without a start value.

**Making one.**

```java
Optional.of("Ravi")       // the value must NOT be null
Optional.of(null)         // NullPointerException
Optional.ofNullable(x)    // x is null -> Optional.empty, otherwise holds x
Optional.empty()          // an empty box
```

**Taking the value out.**

```java
findUser(2).orElse("Guest")                                   // "Guest"
findUser(2).orElseGet(() -> loadDefault())                    // runs loadDefault() only because it is empty
findUser(2).orElseThrow()                                     // NoSuchElementException: No value present
findUser(2).orElseThrow(() -> new IllegalArgumentException("user 2 not found"))
findUser(2).get()                                             // same as orElseThrow(), but the name hides the danger
```

Prefer `orElseThrow()` to `get()`: they do the same thing, but `orElseThrow` says what happens.

**The classic trap: `orElse` vs `orElseGet`.**

```java
findUser(1).orElse(loadFromDb());           // calls the DB, even though Ravi was found
findUser(1).orElseGet(() -> loadFromDb());  // no DB call
```

- `orElse(x)`: Java computes `x` **first**, before it even looks inside the box. So the DB call always happens.
- `orElseGet(() -> ...)`: you pass a recipe, and it runs **only if the box is empty**.

If the default is expensive (a DB or network call), use `orElseGet`.

**Working inside the box without opening it.**

```java
findUser(1).map(String::toUpperCase)          // Optional[RAVI]
findUser(2).map(String::toUpperCase)          // Optional.empty: map skips an empty box
findUser(1).filter(n -> n.startsWith("A"))    // Optional.empty: Ravi failed the check
findUser(1).ifPresentOrElse(n -> System.out.println("Hi " + n),
                            () -> System.out.println("no user"));   // Hi Ravi
```

`flatMap` is for a function that already returns an `Optional`:

```java
Optional<String> findEmail(String name) { ... }
findUser(1).map(this::findEmail)       // Optional[Optional[ravi@mail.com]]: a box inside a box
findUser(1).flatMap(this::findEmail)   // Optional[ravi@mail.com]
```

`if (opt.isPresent()) { use(opt.get()); }` is a null check with extra steps. Use `map`, `orElse` or `ifPresent` instead.

**Where it does not belong.** Use it only as a **return type**:
- **Fields:** it is not `Serializable`, and it wraps every value in an extra object.
- **Method parameters:** the caller can still pass `null` instead of an `Optional`. Use overloading or a plain nullable parameter.
- **Collections:** return an empty list, not an `Optional` of a list.

Never return `null` from a method whose return type is `Optional`. Return `Optional.empty()`.

Say it like this: "Optional is a return type that says the result may be missing, so the caller must handle it. I use `orElseGet` for expensive defaults, because `orElse` always evaluates its argument. I use `map` and `flatMap` instead of `isPresent` + `get`. I don't use it for fields, parameters or collections."

**Before the next part:** answer these out loud, from memory:
1. What is a functional interface? Name the built-in ones with their signatures. What does `Predicate` return?
2. Why is `Comparator` a functional interface but `Comparable` isn't?
3. What is a lambda? How is it different from an anonymous class?
4. Why were default and static methods added to interfaces? What if a class gets the same default method from two interfaces?
5. Stream vs Collection?
6. Intermediate vs terminal operations. Why are streams lazy?
7. Can you reuse a stream?
8. map vs flatMap, with a case where only flatMap works
