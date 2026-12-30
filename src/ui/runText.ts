import {Key, useT} from '../i18n';
import {useStore} from '../session/store';
import {Run} from '../storage/runs';
import {settingsStore} from '../storage/settings';

function runTags(run: Run): Key[] {
  const tags: Key[] = [];
  if (run.source !== 'ble') {
    tags.push(run.source === 'demo' ? 'tag_demo' : 'tag_csv');
  }
  if (run.status !== 'complete') {
    tags.push(run.status === 'aborted' ? 'tag_aborted' : 'tag_incomplete');
  }
  return tags;
}

/** Fecha del ensayo y, si corresponde, de dónde salió o cómo terminó. */
export function useWhen(): (run: Run) => string {
  const t = useT();
  const lang = useStore(settingsStore, s => s.lang);
  return run =>
    [
      new Date(run.startedAt).toLocaleString(lang === 'en' ? 'en-US' : 'es', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      ...runTags(run).map(k => t(k)),
    ].join(' · ');
}
