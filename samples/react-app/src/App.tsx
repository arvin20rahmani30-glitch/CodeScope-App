import { Header } from '@/components/Header';
import { TodoList } from '@/components/TodoList';
import { useTodos } from '@/hooks/useTodos';

/** Root component: owns the todo state and wires it to the list. */
export function App() {
  const { todos, add, toggle } = useTodos();
  return (
    <>
      <Header title="Todos" />
      <TodoList items={todos} onAdd={add} onToggle={toggle} />
    </>
  );
}
