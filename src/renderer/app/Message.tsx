import type { AppState, BuildPart, ChatMessage } from '../../shared/contracts';
import { partApplyState, skillOrderText } from '../view-model';
import { api, useRun } from './api';
import { RichText } from './RichText';
import { Button } from './ui';

const parts: Array<[BuildPart, string]> = [['runes', 'Aplicar runas'], ['spells', 'Aplicar feitiços'], ['items', 'Aplicar itens']];

/** "Apply to client" card under a reply that carries a build; the click is the user's decision. */
function BuildCard({ message, index, state }: { message: ChatMessage; index: number; state: AppState }) {
  const run = useRun();
  const build = message.build!;
  const skills = skillOrderText(build.skills);
  const available = parts.filter(([part]) => build[part]);
  return (
    <div className="build-card">
      <span className="eyebrow">{available.length ? 'Aplicar no cliente' : 'Build'} · {build.champion}</span>
      {skills && <p className="muted" style={{ margin: 0 }}><b>Habilidades</b> {skills}</p>}
      {available.length > 0 && (
        <div className="build-actions">
          {available.map(([part, label]) => {
            const apply = partApplyState(state, part);
            return <Button key={part} size="sm" disabled={!apply.enabled} title={apply.reason} onClick={() => run(() => api.applyBuild(index, part))}>{label}</Button>;
          })}
        </div>
      )}
    </div>
  );
}

export function Message({ message, index, state }: { message: ChatMessage; index: number; state: AppState }) {
  if (message.role !== 'assistant') return <div className={`message ${message.role}`}>{message.text}</div>;
  return (
    <div className="message assistant">
      <RichText text={message.text} />
      {message.build && <BuildCard message={message} index={index} state={state} />}
    </div>
  );
}
