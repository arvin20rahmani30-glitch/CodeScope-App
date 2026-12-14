import { useState } from 'react';
import { loadTodos, saveTodos } from '@/utils/storage';

export function useTodos() {
  const [todos, setTodos] = useState(loadTodos());
  function add(text: string) {
    const next = [...todos, { id: todos.length + 1, text, done: false }];
    setTodos(next);
    saveTodos(next);
  }
  const toggle = (id: number) => {
    const next = todos.map((t) => (t.id === id ? { ...t, done: !t.done } : t));
    setTodos(next);
    saveTodos(next);
  };
  return { todos, add, toggle };
}
