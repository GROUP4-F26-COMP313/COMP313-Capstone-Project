interface VerifiedBadgeProps {
  verified: boolean;
  language: string;
}

export default function VerifiedBadge({ verified, language }: VerifiedBadgeProps) {
  return (
    <span
      aria-label={verified ? `${language} verified` : `${language} not verified`}
      style={verified ? undefined : { filter: "grayscale(1)" }}
    >
      ✅
    </span>
  );
}
