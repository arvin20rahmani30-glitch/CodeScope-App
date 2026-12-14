import { useCallback } from 'react';
import { TodoItem } from '@/components/TodoItem';
import { formatTitle } from '@/utils/format';

/** Renders the todos and a button that adds a new one. */
export function TodoList({ items, onAdd, onToggle }: { items: { id: number; text: string; done: boolean }[]; onAdd: (t: string) => void; onToggle: (id: number) => void }) {
  const handleAdd = useCallback(() => onAdd(formatTitle('new item')), [onAdd]);
  function handleToggle(id: number) {
    return () => onToggle(id);
  }
  return (
    <ul>
      {items.map((t) => <TodoItem key={t.id} text={t.text} done={t.done} onToggle={handleToggle(t.id)} />)}
      <button onClick={handleAdd}>Add</button>
    </ul>
  );
}
