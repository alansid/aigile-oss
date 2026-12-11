export interface FlowTextLine {
  id: string;
  text: string;
  refs?: Array<{ label: string; kind: string; id?: string }>;
  as?: string;
  judge?: Record<string, unknown> | null;
}
