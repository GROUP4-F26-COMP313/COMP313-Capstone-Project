export default function ReputationScore({ value }: { value: number }) {
  return (
    <span aria-label={`Reputation: ${value.toFixed(1)} out of 5`} className="inline-flex items-center gap-2 rounded-full border border-[#e3d7c6] bg-[#fffdf8] px-3 py-1 text-sm text-[#6e655c]">
      <span aria-hidden="true" className="text-[#946e31]">★</span>
      <span>Reputation <strong className="text-[#1c1915]">{value.toFixed(1)} / 5</strong></span>
    </span>
  );
}
