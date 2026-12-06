import { useState } from 'react';
import { L } from '../../../shared/i18n';
import { Modal } from '../../../shared/ui/modal';
import type { FlowReportDocument } from '../types';
import { AuthImage, downloadCardFile } from './card-files-section';

export function FlowReportFiles({ project, docs }: { project: string; docs: FlowReportDocument[] }) {
  const [preview, setPreview] = useState<FlowReportDocument | null>(null);
  const url = (doc: FlowReportDocument) =>
    `/api/projects/${encodeURIComponent(project)}/docs/${encodeURIComponent(doc.docId)}`;
  return (
    <div className="flow-docs">
      {[...new Map(docs.map(doc => [doc.docId, doc])).values()].map(doc =>
        /^(png|jpe?g)$/i.test(doc.ext) ? (
          <button key={doc.docId} className="fg-cell" type="button" onClick={() => setPreview(doc)}>
            <AuthImage src={url(doc)} alt={L(`放大 ${doc.name}`, `Enlarge ${doc.name}`)} />
          </button>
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
      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(null)} size="wide">
          <AuthImage src={url(preview)} alt={preview.name} className="flow-report-preview" />
        </Modal>
      )}
    </div>
  );
}
