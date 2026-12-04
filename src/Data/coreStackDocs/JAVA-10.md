# Streams Live-Coding: Group, Aggregate, Sort

Most stream coding rounds ask for one shape: group the data, aggregate each group, then sort the groups. Work through this one example in an IDE until you can write it from an empty file.

## The task

Given a list of employees, return the average salary of each department, **highest average first**, in a map that keeps that order.

```java
import java.util.*;
import java.util.stream.*;
import static java.util.stream.Collectors.*;

record Employee(String name, String dept, double salary) {}

List<Employee> emps = List.of(
    new Employee("Asha", "ENG", 120000),  new Employee("Ravi", "ENG", 95000),
    new Employee("Meera", "ENG", 120000), new Employee("Karan", "ENG", 80000),
    new Employee("Neha", "SALES", 60000), new Employee("Vikram", "SALES", 45000),
    new Employee("Priya", "HR", 50000));
```

Expected result: `{ENG=103750.0, SALES=52500.0, HR=50000.0}`.

## Building it step by step

```mermaid
flowchart LR
    A["employees"] --> B["groupingBy dept<br/>+ averagingDouble"]
    B --> C["entrySet<br/>stream"]
    C --> D["sorted by value,<br/>highest first"]
    D --> E["toMap into a<br/>LinkedHashMap"]
```

**1. Group and aggregate.** `groupingBy` makes one bucket per department, and the downstream collector `averagingDouble` turns each bucket into one number:

```java
Map<String, Double> avg = emps.stream()
        .collect(groupingBy(Employee::dept, averagingDouble(Employee::salary)));
// {HR=50000.0, SALES=52500.0, ENG=103750.0}   a HashMap: the order is not ours
```

**2. Sort the groups.** A map cannot be sorted in place, so stream its entries and sort them by value, highest first:

```java
avg.entrySet().stream()
   .sorted(Map.Entry.<String, Double>comparingByValue().reversed())
```

**3. Collect in that order.** The four-argument `toMap` takes the map to build. `LinkedHashMap::new` keeps insertion order, so the sorted order survives:

```java
Map<String, Double> result = emps.stream()
        .collect(groupingBy(Employee::dept, averagingDouble(Employee::salary)))
        .entrySet().stream()
        .sorted(Map.Entry.<String, Double>comparingByValue().reversed())
        .collect(toMap(Map.Entry::getKey, Map.Entry::getValue,
                       (a, b) -> a, LinkedHashMap::new));
// {ENG=103750.0, SALES=52500.0, HR=50000.0}
```

## The traps

- **Losing the order.** A plain `toMap(Map.Entry::getKey, Map.Entry::getValue)` builds a HashMap again and returns `{HR=50000.0, SALES=52500.0, ENG=103750.0}`: the sort is thrown away.
- **The merge function.** The four-argument `toMap` needs one before the map supplier, even though no key repeats here. `(a, b) -> a` is enough.
- **The type witness.** `Map.Entry.comparingByValue().reversed()` does not compile ("no suitable method found for sorted"): before `.reversed()`, Java cannot infer the entry types. Write `Map.Entry.<String, Double>comparingByValue()`.

## The same skeleton, other questions

Swap the downstream collector and the same pipeline answers the usual follow-ups:
- head count per department: `counting()`
- names per department: `mapping(Employee::name, joining(", "))`
- highest-paid per department: `collectingAndThen(maxBy(Comparator.comparingDouble(Employee::salary)), Optional::get)`
- departments whose total is above a limit: `summingDouble(Employee::salary)`, then `filter` the entries before sorting.

Say it like this, while you code: "Group by department, aggregate with a downstream collector, then stream the entry set, sort, and collect into a LinkedHashMap to keep the order."

**Before the next part:** close this page, write the pipeline from an empty file, then change it to return each department's head count, largest first: `{ENG=4, SALES=2, HR=1}`.
