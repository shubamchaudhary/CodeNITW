# JVM Memory and Garbage Collection

## 1. Stack and heap: what lives where

The JVM splits memory into areas with different owners and lifetimes:
- The **stack** is per thread. Every method call pushes a **frame** that holds the method's local variables: primitive values, and references (addresses) to objects. When the method returns, its frame is popped: last in, first out.
- The **heap** is shared by all threads. Every object created with `new` lives here, whoever created it.
- **Metaspace** holds class metadata: class structures and method bytecode. It lives in native memory, outside the heap.

```java
void run() {
    int count = 10;              // the value 10 sits in run()'s frame
    Person p1 = new Person();    // the object is on the heap; p1, in the frame, holds its address
    Person p2 = p1;              // copies the address: two references, one object
}
```

```mermaid
flowchart LR
    subgraph ST["Stack of the calling thread"]
        F["run() frame:<br/>count = 10<br/>p1, p2"]
    end
    subgraph HP["Heap, shared"]
        O["Person object"]
    end
    F --> O
```

When `run()` returns, its frame is popped: `count`, `p1` and `p2` are gone. The `Person` object is still on the heap, now with nothing pointing to it. Reclaiming it is the garbage collector's job.

Correction: "primitives live on the stack, objects on the heap" is only partly true. A primitive local variable lives in the frame, but a primitive field (`int age` inside `Person`) lives inside the object, on the heap. And the JIT can avoid heap allocation for an object that never escapes its method (**escape analysis**).

Also asked: why is the stack thread-safe? Each thread has its own stack, so local variables are never shared. Objects on the heap can be shared, and that is where races happen.

What breaks:
- Each thread's stack has a fixed size, set by `-Xss` (about 1 MB by default on 64-bit Linux). Recursion with no base case keeps pushing frames until `java.lang.StackOverflowError`. A common production cause: two objects that point to each other (a parent and its children) printed by `toString` or serialized to JSON, each one calling the other forever.
- The heap has a maximum size, `-Xmx`. When live objects no longer fit, the JVM throws `java.lang.OutOfMemoryError: Java heap space`.

Say it like this: "Each thread's stack holds frames of local variables and references, popped when a method returns; every object lives on the shared heap until the garbage collector reclaims it."

## 2. Garbage collection

### When an object becomes garbage

```java
Person a = new Person();     // object #1
Person b = new Person();     // object #2
a = b;                        // a and b both point to #2
```

After the last line, nothing points to object #1. It is garbage. But "nothing points to it" is not exactly how the JVM decides.

The JVM starts from **GC roots** and follows references:
- local variables in every live stack frame,
- static fields of loaded classes,
- active threads,
- references held by native code (JNI).

Every object reachable from a root, directly or through other objects, is **live**. Everything else is garbage, whatever points to it.

```mermaid
flowchart LR
    R1["GC root:<br/>local var b"] --> O2["object #2"]
    R2["GC root:<br/>static CACHE"] --> M["HashMap"] --> O3["object #3"]
    X["object #4"] --> Y["object #5"]
    Y --> X
    O1["object #1"]
```

- Object #2 is live: a local variable points to it.
- Object #3 is live through the static map. This is how most memory leaks happen.
- Objects #4 and #5 point to each other, but no root reaches them, so both are garbage. Reachability handles cycles, which reference counting cannot.
- Object #1 is garbage.

Correction: "an object is garbage when its reference count is zero." Java does not count references; it traces from roots, so unreachable cycles are collected.

**When the GC runs** is the JVM's decision, mostly when a memory area fills up. `System.gc()` only asks; the JVM may ignore it, and `-XX:+DisableExplicitGC` makes it ignore it always. Never rely on it in production code.

Say it like this: "An object is garbage when no chain of references reaches it from a GC root, such as a stack variable, a static field or a live thread; cycles do not keep each other alive."

### Generations: young and old

The heap is split by age, because of the **weak generational hypothesis**: most objects die young. A web service creates thousands of objects per request (DTOs, strings, iterators) that are garbage milliseconds later, and a few (caches, connection pools) that live for hours. Checking the long-lived ones on every collection would waste time.

```mermaid
flowchart LR
    subgraph YG["Young generation"]
        E["Eden:<br/>every new object"] --> S["Survivor spaces<br/>S0 and S1"]
    end
    S -->|"age reaches<br/>the threshold"| OG["Old generation"]
```

- The **young generation** has three parts: **Eden**, where every new object is created, and two **survivor spaces**, S0 and S1. One survivor space is always empty.
- A **minor GC** collects the young generation only. It is frequent and fast, because most objects there are dead. It **copies** the live objects from Eden and the full survivor space into the empty one, then clears the rest in one go. Dead objects cost nothing.
- An object's **age** is how many minor GCs it has survived. **Promotion** moves it to the **old generation** once its age reaches the **tenuring threshold**, `-XX:MaxTenuringThreshold` (default 15).
- When the old generation fills, a **major GC** (or full GC) collects it, usually with a much longer pause.

A **stop-the-world (STW) pause** freezes every application thread while the collector works. A minor GC pauses for milliseconds; a full GC on a large heap can pause for seconds.

Correction: the young generation is not collected with mark-sweep. It uses **copying**: live objects are copied out and the source space is cleared at once. That is why survivor spaces exist.

Say it like this: "New objects go to Eden; each minor GC copies the survivors between S0 and S1 and ages them; at the tenuring threshold, 15 by default, they are promoted to the old generation, which is collected less often by a major GC."

### How a collector reclaims memory

Every collector does some combination of four moves.
- **Mark**: start at the GC roots and mark every reachable object. Only live objects are visited.
- **Sweep**: walk the memory and free everything that was not marked.
- **Compact**: slide the live objects together so the free space is one block.
- **Copy**: copy live objects to an empty area and clear the old area wholesale (how the young generation is collected).

Why compact: after a plain sweep, free memory is scattered in small holes (**fragmentation**). A large array may not fit in any hole even though the total free space is enough. Compaction fixes that, at the cost of moving objects and updating every reference to them.

Correction: "mark-and-sweep marks the unreferenced objects for deletion." The mark phase marks the reachable, live objects. Everything left unmarked is what the sweep frees.

### Strong, soft, weak and phantom references

- **Strong reference**: the normal kind, `Person p = new Person()`. While it is reachable, the GC never collects the object.
- **Soft reference**: the GC may clear it, but only when memory is low. Before an `OutOfMemoryError`, all softly reachable objects are cleared. Good for memory-sensitive caches.
- **Weak reference**: if only weak references reach the object, the next GC clears it, whether memory is low or not. `WeakHashMap` holds its keys weakly, so an entry disappears once its key is no longer used elsewhere.
- **Phantom reference**: `get()` always returns null. It only tells you, through a `ReferenceQueue`, that the object has been collected, so you can clean up native resources. `Cleaner` is built on it.

Say it like this: "Strong keeps the object, soft lets the GC take it when memory is low, weak lets the GC take it at the next collection, and phantom only tells me it is gone."

## 3. When production goes down

Memory problems take a service down in a few recognisable ways, and each one leaves a different signature.

### OutOfMemoryError, by message

The text after `OutOfMemoryError` says which area ran out:
- `Java heap space`: live objects do not fit in `-Xmx`. A leak, or a heap that is too small.
- `GC overhead limit exceeded`: the JVM spends over 98% of its time in GC and frees under 2% of the heap. Almost always a leak. (Parallel GC.)
- `Metaspace`: too many classes loaded, often a class loader leak (repeated redeploys, or code that keeps generating classes).
- `unable to create native thread`: the OS will not give another thread, from too many threads or a process limit. Usually a thread leak, such as a new thread or pool per request.
- `Direct buffer memory`: off-heap NIO buffers exceed `-XX:MaxDirectMemorySize`.

### Memory leaks

A service runs fine for three days, then dies with `java.lang.OutOfMemoryError: Java heap space`. Restarting fixes it for three more days. That pattern is a **memory leak**: objects the program no longer needs but still references, so the GC can never free them.

```java
class SessionStore {
    static final Map<String, Session> SESSIONS = new HashMap<>();
    void login(String id, Session s) { SESSIONS.put(id, s); }
    // logout never removes the entry
}
```

The static map is a GC root, so every session ever created stays reachable. Memory climbs after every GC until the heap is full. The fix: remove the entry on logout, and bound the map (an LRU with `removeEldestEntry`, or Caffeine with `expireAfterAccess`).

Common leaks:
- static collections that only grow (caches with no size limit or expiry);
- listeners and callbacks registered and never removed;
- `ThreadLocal` values in thread pools: pool threads never die, so values never go away unless `remove()` is called;
- unclosed connections and streams (use try-with-resources);
- inner classes holding a hidden reference to their outer object.

### Long GC pauses

A service can also go down with no error at all. When the heap is nearly full, the JVM runs full GC after full GC, each one a long stop-the-world pause that frees almost nothing. CPU sits at 100%, requests time out, health checks fail, and the orchestrator restarts the instance. The causes: a leak (caught before it becomes an `OutOfMemoryError`), a heap too small for the live data, or survivor spaces too small, so short-lived objects are promoted early (**premature promotion**) and fill the old generation.

### The JVM inside a container

A Spring Boot service runs in a Kubernetes pod with a 1 GiB memory limit. Two things can go wrong.
- With no heap flags, the JVM sets the maximum heap to **25%** of the container's memory (`-XX:MaxRAMPercentage` defaults to 25). Only 256 MB of heap: `OutOfMemoryError` while most of the pod's memory sits unused.
- With `-Xmx1g`, the heap alone fills the limit. The JVM also needs memory outside the heap: metaspace, thread stacks, the JIT's code cache, GC structures and direct buffers. The pod goes over 1 GiB, and Kubernetes kills it with **OOMKilled** (exit code 137). There is no Java exception and no heap dump: the kernel killed the process.

The fix: size the heap as a share of the container and leave room for the rest, with `-XX:MaxRAMPercentage=75` (a heap of about 768 MB here). The JVM reads the container's limits since Java 10 (and 8u191).

Also asked: "OOMKilled vs OutOfMemoryError?" `OutOfMemoryError` is the JVM refusing an allocation inside its heap or another area it manages; the process can log it and write a heap dump. OOMKilled is the operating system ending the whole process for exceeding the container's limit.

### How to diagnose

- Turn on `-XX:+HeapDumpOnOutOfMemoryError` (with `-XX:HeapDumpPath`), so the JVM writes a heap dump when it dies.
- Take a dump on a live process: `jcmd <pid> GC.heap_dump file.hprof`.
- Open it in Eclipse MAT. Its leak suspects report shows what holds the most memory and the reference chain from a GC root to it.
- GC logs (`-Xlog:gc*:file=gc.log`): if the heap after each full GC keeps rising, it is a leak; if it stays flat but near the limit, the heap is too small.
- For thread problems (`unable to create native thread`, a service that hangs), take a thread dump with `jcmd <pid> Thread.print` and look for thousands of threads or threads stuck waiting.

Flags worth setting on every production JVM: `-Xms` equal to `-Xmx` (or `MaxRAMPercentage` in a container), so the heap is sized up front and never resizes under load, plus `-XX:+HeapDumpOnOutOfMemoryError` and GC logging, so the next failure leaves evidence.

Say it like this: "A Java memory leak is an object still reachable from a root, such as a static map, that the program no longer needs; I confirm it with GC logs and a heap dump in Eclipse MAT, then remove or bound whatever holds the references. In a container I set MaxRAMPercentage around 75, so the heap scales with the pod's limit and leaves room for metaspace, thread stacks and direct memory; otherwise the kernel OOMKills the pod with exit code 137."

## 4. The collectors, and which to pick

Every collector trades off two goals:
- **Throughput**: the share of time spent running the app instead of collecting.
- **Latency**: how long the app pauses during a collection.

A nightly batch job wants throughput and does not care about a 2-second pause. A checkout API that must answer within 200 ms cannot afford one.

**Serial GC** (`-XX:+UseSerialGC`): one GC thread, all work stop-the-world. For small heaps. The JVM picks it automatically on machines with one CPU or under about 1792 MB of memory, which includes many small containers.

**Parallel GC** (`-XX:+UseParallelGC`): many GC threads, still stop-the-world. Best throughput, longer pauses. The default up to Java 8. Good for batch jobs.

**CMS** (Concurrent Mark Sweep): marked the old generation concurrently with the app to shorten pauses, but did not compact, so it fragmented and sometimes fell back to a long full GC. Deprecated in Java 9 and **removed in Java 14**.

Correction: "the latest Java versions use CMS." CMS no longer exists. Modern Java uses G1 by default, with ZGC for very low pauses.

**G1** (Garbage First, `-XX:+UseG1GC`), the default since Java 9:
- The heap is split into equal **regions** (1 to 32 MB). Each region is Eden, survivor, old or **humongous** (an object at least half a region) at any moment, so generations are sets of regions, not fixed blocks.
- Marking runs concurrently with the app.
- It collects the regions with the most garbage first (hence the name), copying their live objects into free regions. Copying compacts as it goes.
- It aims for a pause target, `-XX:MaxGCPauseMillis` (default 200 ms), by choosing how many regions to collect in each pause.

**ZGC** (`-XX:+UseZGC`): does almost everything concurrently, including moving objects, so pauses stay under about a millisecond whatever the heap size, up to terabytes. It costs some throughput and CPU. Generational since Java 21, and generational by default from Java 23. **Shenandoah** is a similar low-pause collector.

Which to pick:
- Default to G1. It balances throughput and pauses for most services.
- Pure throughput, pauses do not matter (batch): Parallel.
- Very strict latency or very large heaps: ZGC.
- Tiny heap or one CPU: Serial.
- Measure with GC logs (`-Xlog:gc*`) before tuning anything.

Say it like this: "Serial and Parallel stop the world, Parallel with many threads for throughput; G1, the default since Java 9, collects the garbage-heaviest regions within a pause target; ZGC does nearly all its work concurrently for sub-millisecond pauses; CMS was removed in Java 14."

## 5. JDK, JRE, JVM and how your code runs

- The **JVM** (Java Virtual Machine) runs bytecode: the `.class` files the compiler produced. It loads classes, manages memory and turns bytecode into machine code.
- The **JRE** (Java Runtime Environment) is the JVM plus the standard class library. Enough to run a program.
- The **JDK** (Java Development Kit) is the JRE plus developer tools: `javac`, `jcmd`, `jmap`, `jstack`. Enough to build one. Since Java 11 there is no separate JRE download; you ship a JDK or build a trimmed runtime with `jlink`.

Inside the JVM:

```mermaid
flowchart LR
    CL["Class loaders:<br/>bootstrap, platform,<br/>application"] --> RA["Runtime data areas:<br/>heap, metaspace,<br/>stacks, PC registers"]
    RA --> EE["Execution engine:<br/>interpreter, JIT,<br/>garbage collector"]
```

- **Class loaders** load a class the first time it is used. A loader first asks its parent, and loads the class itself only if the parent cannot. This is **parent delegation**, and it stops your code from replacing `java.lang.String`. Bootstrap loads the core classes, platform loads the rest of the JDK, application loads your classpath.
- **Runtime data areas** are where data lives while the program runs: the heap and metaspace are shared by all threads; each thread has its own stack and program counter.
- The **execution engine** starts by interpreting bytecode. Methods that run often are compiled to machine code by the **JIT** (just-in-time) compiler: C1 compiles quickly, C2 optimises harder. This is why Java gets faster after warming up.

**Metaspace and PermGen.** Metaspace (Java 8+) grows as needed and has no limit by default; cap it with `-XX:MaxMetaspaceSize`. Up to Java 7 the same data sat in **PermGen**, a fixed-size area that filled up with `OutOfMemoryError: PermGen space`, common in app servers that redeployed many times. A class's metadata is freed only when its class loader becomes unreachable, so a leaked class loader keeps every class it loaded.

Correction: static variables and the String pool are not in metaspace. Since Java 7 they live in the heap.

Say it like this: "The JDK builds, the JRE runs, and inside the JVM class loaders load classes by parent delegation, runtime areas hold the data, and the execution engine interprets, JIT-compiles hot code, and collects garbage. Since Java 8, class metadata lives in metaspace, in native memory, instead of PermGen's fixed size."

**Before the next part:** from memory, list the OutOfMemoryError messages with the cause of each, then explain how GC logs tell a leak apart from a heap that is simply too small.
