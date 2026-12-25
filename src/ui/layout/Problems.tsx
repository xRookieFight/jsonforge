import { AlertTriangle, CircleX } from "lucide-react";
import { validateProject } from "../../core/validation/ProjectValidator";
import { useProjectStore } from "../../state/projectStore";

export function Problems({ close }: { close(): void }) {
  useProjectStore(s => s.version);
  const issues = validateProject();
  return <div className="issues">
    {!issues.length && <span>No problems found</span>}
    {issues.map(({ screenId, screenName, elementId, severity, message }, index) => (
      <button key={index} onClick={() => {
        const store = useProjectStore.getState();
        store.setActiveScreen(screenId);
        store.selectOnly(elementId);
        close();
      }}>
        {severity === "error" ? <CircleX color="var(--jf-danger)" size={15} /> : <AlertTriangle color="var(--jf-warning)" size={15} />}
        <b>{screenName}</b>{message}
      </button>
    ))}
  </div>;
}
