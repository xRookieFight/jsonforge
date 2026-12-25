import { useState } from "react";
import { Container } from "../../core/di/Container";
import { ProjectService } from "../../core/services/ProjectService";
import { TemplateId } from "../../core/services/templates/ProjectTemplates";
import { ModalShell } from "./ModalShell";

interface Props {
  open: boolean;
  onClose(): void;
}

export function NewProjectModal({ open, onClose }: Props) {
  const [name, setName] = useState("untitled_form");
  const [namespace, setNamespace] = useState("custom_namespace");
  const [template, setTemplate] = useState<TemplateId>("server_form");

  const submit = () => {
    Container.resolve<ProjectService>(ProjectService.NAME).createNew(name.trim(), namespace.trim(), template);
    onClose();
  };

  return (
    <ModalShell title="New Project" open={open} onClose={onClose}>
      <form className="jf-form" onSubmit={e => { e.preventDefault(); submit(); }}>
        <div className="jf-form__row">
          <label htmlFor="project-name">Name</label>
          <input id="project-name" autoFocus className="jf-input" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="jf-form__row">
          <label htmlFor="namespace">Namespace</label>
          <input id="namespace" className="jf-input" value={namespace} onChange={e => setNamespace(e.target.value)} />
        </div>
        <div className="jf-form__row">
          <label htmlFor="template">Template</label>
          <select id="template" className="jf-input" value={template} onChange={e => setTemplate(e.target.value as TemplateId)}>
            <option value="server_form">Server Form (vanilla)</option>
            <option value="blank">Blank Panel</option>
          </select>
        </div>
        <div className="jf-form__actions">
          <button type="button" className="jf-btn jf-btn--ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="jf-btn jf-btn--primary" disabled={!name.trim() || !namespace.trim()}>Create</button>
        </div>
      </form>
    </ModalShell>
  );
}
