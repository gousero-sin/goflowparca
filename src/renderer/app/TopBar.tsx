import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Pin, Plug, Search, Settings2, UserRound } from 'lucide-react';
import { FlowMotion, NCInput } from 'goflow-core';
import { aiNames, type AppState, type SearchResult } from '../../shared/contracts';
import { formatClock } from '../../shared/format';
import { dockTitle } from '../view-model';
import { api, useRun } from './api';
import { brandAssets } from './assets';
import { ChampionIcon, ProfileIcon } from './game';
import { useRouter } from './router';
import { Button, IconButton, Toggle } from './ui';

function SearchBox() {
  const { go } = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SearchResult>({ champions: [], player: null });
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); input.current?.focus(); input.current?.select(); }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  useEffect(() => {
    const text = query.trim();
    if (!text) { setResults({ champions: [], player: null }); return; }
    const timer = setTimeout(() => { api.search(text).then(found => { setResults(found); setSelected(0); }).catch(() => undefined); }, text.includes('#') ? 350 : 120);
    return () => clearTimeout(timer);
  }, [query]);

  const options = [
    ...results.champions.map(champion => ({ key: `c${champion.id}`, label: champion.name, hint: 'Campeão', icon: <ChampionIcon id={champion.id} size={26} />, action: () => go({ page: 'champion', id: champion.id }) })),
    ...(results.player ? [{ key: 'player', label: `${results.player.name}${results.player.tag ? ` #${results.player.tag}` : ''}`, hint: 'Perfil', icon: <ProfileIcon id={null} size={26} />, action: () => go({ page: 'profile', puuid: results.player!.puuid }) }] : []),
    ...(query.includes('#') && !results.player ? [{ key: 'lookup', label: `Procurar “${query.trim()}”`, hint: 'Riot ID', icon: <UserRound size={18} />, action: () => go({ page: 'profile', riotId: query.trim() }) }] : []),
  ];
  const pick = (index: number) => {
    const option = options[index];
    if (!option) return;
    option.action();
    setOpen(false);
    setQuery('');
    input.current?.blur();
  };

  return (
    <div className="search">
      <Search size={16} />
      <NCInput ref={input} value={query} placeholder="Campeão ou Nome#TAG" aria-label="Pesquisar campeões ou invocadores"
        onChange={event => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setSelected(value => Math.min(options.length - 1, value + 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setSelected(value => Math.max(0, value - 1)); }
          if (event.key === 'Enter') pick(selected);
          if (event.key === 'Escape') { setOpen(false); input.current?.blur(); }
        }} />
      <kbd>Ctrl K</kbd>
      {open && options.length > 0 && (
        <FlowMotion preset="rise" className="search-results" role="listbox">
          {options.map((option, index) => (
            <button key={option.key} type="button" role="option" aria-selected={index === selected} className="search-item" onMouseDown={() => pick(index)}>
              {option.icon}<span>{option.label}</span><small>{option.hint}</small>
            </button>
          ))}
        </FlowMotion>
      )}
    </div>
  );
}

function statusText(state: AppState): string {
  if (state.client === 'queueing' && state.search) return `${dockTitle(state)} · ${formatClock(state.search.timeInQueue)}`;
  if (state.client === 'champ-select' && state.champSelect?.timeLeft != null) return `${dockTitle(state)} · ${state.champSelect.timeLeft}s`;
  return dockTitle(state);
}

export function TopBar({ state, chatOpen, unread, onToggleChat }: { state: AppState; chatOpen: boolean; unread: boolean; onToggleChat(): void }) {
  const run = useRun();
  const { go } = useRouter();
  return (
    <header className="topbar">
      <div className="brand">
        <img src={brandAssets.mark} alt="" />
        <b>League<span>Parça</span></b>
      </div>
      <SearchBox />
      <span className="topbar-spacer" />
      <span className="status-pill" data-state={state.client} title={state.patch ? `Patch ${state.patch}` : undefined}><i />{statusText(state)}</span>
      <span className="status-pill status-pill--switch" title="Aceita as partidas encontradas. Fica salvo.">
        <Toggle checked={state.autoaccept} onChange={value => run(() => api.setAutoaccept(value))} label="Autoaccept" />
      </span>
      {state.settings.aiEnabled ? (
        <Button size="sm" variant={chatOpen ? 'primary' : 'accent-outline'} icon={<MessageSquare size={14} />} onClick={onToggleChat} title={`Conversar com o Parça (${aiNames[state.settings.aiProvider].name})`}>
          Parça{unread && !chatOpen && <span className="live-dot" aria-label="mensagem nova" />}
        </Button>
      ) : (
        <Button size="sm" variant={chatOpen ? 'primary' : 'accent-outline'} icon={<Plug size={14} />} onClick={onToggleChat} title="A IA está desligada. Entre com a sua conta do ChatGPT, do Claude ou do Google para ligar o Parça.">Conectar o Parça</Button>
      )}
      {state.summoner && (
        <button type="button" className="summoner-chip" onClick={() => go({ page: 'profile' })} title="Seu perfil">
          <ProfileIcon id={state.summoner.iconId ?? null} size={26} />
          <span>{state.summoner.name}</span><small>{state.summoner.level}</small>
        </button>
      )}
      <IconButton label="Manter por cima das outras janelas (sai de cima durante a partida)" pressed={state.pinned} onClick={() => run(() => api.setPinned(!state.pinned))}><Pin size={16} /></IconButton>
      <IconButton label="Configurações" onClick={() => go({ page: 'settings' })}><Settings2 size={16} /></IconButton>
    </header>
  );
}
