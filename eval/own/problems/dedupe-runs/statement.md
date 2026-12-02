# Dedupe runs

Read a sequence of integers and remove every element that is equal to the element just before it
in the original sequence. Print what is left, in order.

## Input

- Line 1: an integer `n` (1 ≤ n ≤ 100000).
- Line 2: `n` integers `a[i]` (|a[i]| ≤ 1000000000), separated by single spaces.

## Output

One line: the remaining integers, separated by single spaces.

## Example

Input

```
8
1 1 2 2 2 3 1 1
```

Output

```
1 2 3 1
```

## Limits

Time limit: 1 second. Memory limit: 256 MB. Compiled with `g++ -std=c++17 -O2`.

## Constraints

The lab constraints and their deductions are in `constraints.json`.
