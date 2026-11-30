function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const named: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return named[char] ?? char;
  });
}

export type Postcard = {
  placeName: string;
  caption: string;
  text: string;
  tick: number;
  photoUrl: string | null;
  pending: boolean;
};

export function postcardHtml(card: Postcard): string {
  const picture = card.photoUrl
    ? `<img src="${esc(card.photoUrl)}" alt="">`
    : `<p class="postcard-pending">${card.pending ? "Photo pending" : esc(card.text)}</p>`;
  return `<figure class="postcard">
    ${picture}
    <figcaption>
      <strong>${esc(card.caption || card.text)}</strong>
      <span>${esc(card.placeName)}</span>
      <span>Tick ${card.tick}</span>
      <span class="according">According to Pip</span>
      <span class="ai-made">AI-made</span>
    </figcaption>
  </figure>`;
}

export function postcardList(cards: Postcard[]): string {
  if (cards.length === 0) {
    return `<div class="empty-state"><h3>No travels yet.</h3><p>When Pip comes back with an account, it will show up here. It is his account, not a checked fact.</p></div>`;
  }
  return `<p class="according-note">According to Pip. These are his accounts, not checked facts.</p>${cards
    .map((card) => postcardHtml(card))
    .join("")}`;
}
