import { L } from '../../../shared/i18n';
import { ImageLink } from '../../../shared/attachments/image-link';
import type { FlowReportDocument } from '../types';
import { downloadCardFile } from './card-files-section';

export function FlowReportFiles({ project, docs }: { project: string; docs: FlowReportDocument[] }) {
  const url = (doc: FlowReportDocument) =>
    `/api/projects/${encodeURIComponent(project)}/docs/${encodeURIComponent(doc.docId)}`;
  return (
    <div className="flow-docs">
      {[...new Map(docs.map(doc => [doc.docId, doc])).values()].map(doc =>
        /^(png|jpe?g|webp)$/i.test(doc.ext) ? (
          <ImageLink
            key={doc.docId}
            className="fg-cell"
            src={url(doc)}
            name={L(`放大 ${doc.name}`, `Enlarge ${doc.name}`)}
          />
        ) : (
          <button
            key={doc.docId}
            className="btn small doc-ref"
            type="button"
            onClick={() => void downloadCardFile({ name: doc.name, downloadUrl: url(doc) })}
          >
            {doc.name}
          </button>
        ),
      )}
    </div>
  );
}
