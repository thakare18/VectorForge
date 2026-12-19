import Badge from "../common/Badge";
import { formatScore } from "../../utils/formatters";

export default function SourceCard({ source }) {
  return (
    <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
      <span className="min-w-0 break-all font-mono text-xs text-gray-300" title={source.id}>{source.fileName || source.id}</span>
      <Badge variant="neon">{formatScore(source.score)}</Badge>
    </div>
  );
}
