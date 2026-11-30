import {STATUS_LABELS} from '../utils/research';

const symbols={pending:'○',running:'◷',paused:'‖',completed:'✓',failed:'!',invalidated:'×',cancelled:'−'};

export default function ResearchStatus({status}) {
  return <span className={`research-status status-${status}`}><span className="status-symbol" aria-hidden="true">{symbols[status] ?? '○'}</span><span className="sr-only">Processamento: </span>{STATUS_LABELS[status] ?? status}</span>;
}
