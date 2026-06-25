import { useState } from "react";
import { Check, Circle, Pin, Plus, Trash2, Loader2 } from "lucide-react";
import type { NewTaskInput, NoteItem, ProductivitySnapshot, TaskItem, TaskPriority, TaskStatus } from "../../types";

interface WorkspaceViewProps {
  snapshot: ProductivitySnapshot;
  onCreateTask: (input: NewTaskInput) => void;
  onSetTaskStatus: (id: number, status: TaskStatus) => void;
  onDeleteTask: (id: number) => void;
  onCreateNote: (title: string, body: string) => void;
  onTogglePinNote: (note: NoteItem) => void;
  onDeleteNote: (id: number) => void;
}

const PRIORITIES: TaskPriority[] = ["high", "normal", "low"];

export function WorkspaceView({
  snapshot,
  onCreateTask,
  onSetTaskStatus,
  onDeleteTask,
  onCreateNote,
  onTogglePinNote,
  onDeleteNote
}: WorkspaceViewProps) {
  const [taskTitle, setTaskTitle] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("normal");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");

  const openTasks = snapshot.tasks.filter((task) => task.status !== "done");
  const doneTasks = snapshot.tasks.filter((task) => task.status === "done");

  return (
    <div className="view workspace-view">
      <header className="view-header">
        <div>
          <h1>Workspace</h1>
          <p>Your local work queue and quick notes. {snapshot.openTaskCount} open task{snapshot.openTaskCount === 1 ? "" : "s"}.</p>
        </div>
      </header>

      <div className="workspace-grid">
        <section className="workspace-col">
          <h2>Tasks</h2>
          <form
            className="task-add-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (taskTitle.trim()) {
                onCreateTask({ title: taskTitle.trim(), priority: taskPriority });
                setTaskTitle("");
                setTaskPriority("normal");
              }
            }}
          >
            <input
              type="text"
              value={taskTitle}
              placeholder="Add a task…"
              onChange={(event) => setTaskTitle(event.target.value)}
            />
            <select value={taskPriority} onChange={(event) => setTaskPriority(event.target.value as TaskPriority)}>
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
            <button type="submit" className="primary-btn">
              <Plus size={16} /> Add
            </button>
          </form>

          <ul className="task-list">
            {openTasks.map((task) => (
              <TaskRow key={task.id} task={task} onSetStatus={onSetTaskStatus} onDelete={onDeleteTask} />
            ))}
            {openTasks.length === 0 && <li className="empty-row">No open tasks. Add one above.</li>}
          </ul>

          {doneTasks.length > 0 && (
            <>
              <h3 className="done-heading">Done ({doneTasks.length})</h3>
              <ul className="task-list">
                {doneTasks.map((task) => (
                  <TaskRow key={task.id} task={task} onSetStatus={onSetTaskStatus} onDelete={onDeleteTask} />
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="workspace-col">
          <h2>Notes</h2>
          <form
            className="note-add-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (noteTitle.trim() || noteBody.trim()) {
                onCreateNote(noteTitle.trim(), noteBody.trim());
                setNoteTitle("");
                setNoteBody("");
              }
            }}
          >
            <input
              type="text"
              value={noteTitle}
              placeholder="Note title (optional)"
              onChange={(event) => setNoteTitle(event.target.value)}
            />
            <textarea
              value={noteBody}
              placeholder="Jot something down…"
              rows={3}
              onChange={(event) => setNoteBody(event.target.value)}
            />
            <button type="submit" className="primary-btn">
              <Plus size={16} /> Add note
            </button>
          </form>

          <div className="note-grid">
            {snapshot.notes.map((note) => (
              <article key={note.id} className={note.pinned ? "note-card pinned" : "note-card"}>
                <header>
                  <strong>{note.title}</strong>
                  <div className="note-card-actions">
                    <button type="button" title={note.pinned ? "Unpin" : "Pin"} onClick={() => onTogglePinNote(note)}>
                      <Pin size={14} fill={note.pinned ? "currentColor" : "none"} />
                    </button>
                    <button type="button" title="Delete" onClick={() => onDeleteNote(note.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </header>
                {note.body && <p>{note.body}</p>}
                <time>{new Date(note.updatedAt).toLocaleString()}</time>
              </article>
            ))}
            {snapshot.notes.length === 0 && <div className="empty-row">No notes yet.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}

function TaskRow({
  task,
  onSetStatus,
  onDelete
}: {
  task: TaskItem;
  onSetStatus: (id: number, status: TaskStatus) => void;
  onDelete: (id: number) => void;
}) {
  const done = task.status === "done";
  const doing = task.status === "doing";
  return (
    <li className={done ? "task-row done" : "task-row"}>
      <button
        type="button"
        className="task-check"
        title={done ? "Mark open" : "Mark done"}
        onClick={() => onSetStatus(task.id, done ? "open" : "done")}
      >
        {done ? <Check size={16} /> : <Circle size={16} />}
      </button>
      <span className={`priority-dot priority-${task.priority}`} aria-hidden />
      <span className="task-title">{task.title}</span>
      {!done && (
        <button
          type="button"
          className="task-doing"
          title={doing ? "Back to open" : "Mark in progress"}
          onClick={() => onSetStatus(task.id, doing ? "open" : "doing")}
        >
          <Loader2 size={14} className={doing ? "spin" : ""} />
        </button>
      )}
      <button type="button" className="task-delete" title="Delete" onClick={() => onDelete(task.id)}>
        <Trash2 size={14} />
      </button>
    </li>
  );
}
