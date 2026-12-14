export interface Todo { id: number; text: string; done: boolean }

export function loadTodos(): Todo[] {
  return JSON.parse(localStorage.getItem('todos') ?? '[]');
}
export function saveTodos(todos: Todo[]): void {
  localStorage.setItem('todos', JSON.stringify(todos));
}
