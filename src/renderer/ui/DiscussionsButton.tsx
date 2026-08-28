export function DiscussionsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="m-btn">
      Discussões
    </button>
  )
}
