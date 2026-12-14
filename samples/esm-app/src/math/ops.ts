export function add(a: number, b: number): number { return a + b; }
export const multiply = (a: number, b: number): number => a * b;
export function factorial(n: number): number {
  return n <= 1 ? 1 : multiply(n, factorial(n - 1));
}
