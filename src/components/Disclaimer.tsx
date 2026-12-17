export const DISCLAIMER_TEXT = 'Pioneers has no association with the board game Settlers of Catan.';

export default function Disclaimer({ variant }: { variant: 'footer' | 'game' }) {
  return <div className={`disclaimer disclaimer-${variant}`} data-testid="disclaimer">{DISCLAIMER_TEXT}</div>;
}
