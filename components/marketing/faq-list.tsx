import type { FaqItem } from "@/types/public-types";

export function FaqList({ items }: { items: FaqItem[] }) {
  return (
    <div className="faq-list">
      {items.map((item) => (
        <div key={item.question}>
        <details className="faq-item">
          <summary>{item.question}<span aria-hidden="true">+</span></summary>
          <p>{item.answer}</p>
        </details>
        </div>
      ))}
    </div>
  );
}
