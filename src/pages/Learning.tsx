import PageHeader from "../components/PageHeader";
import SectionHeading from "../components/SectionHeading";
import Separated from "../components/Separated";
import { learning } from "../data/learning";
import { site } from "../data/site";

export default function Learning() {
  return (
    <>
      <PageHeader title="Learning">
        <p>What I am learning right now, and what I am interested in.</p>
      </PageHeader>

      <ul>
        {learning.map((item) => (
          <li
            key={item.topic}
            className="grid gap-4 border-b border-rule py-9 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:items-baseline sm:gap-10 sm:py-12"
          >
            <h2 className="font-display text-[clamp(2.4rem,6vw,5rem)] leading-[0.9] font-extrabold text-balance text-ink">
              {item.topic}
            </h2>
            <div className="max-w-xl">
              <p className="text-lg leading-relaxed text-muted">{item.note}</p>
              {item.link && (
                <p className="mt-4 font-mono text-[0.72rem] tracking-[0.12em] uppercase">
                  <a href={item.link.url} className="link">
                    {item.link.label}
                    <span className="sr-only">: {item.topic}</span> <span aria-hidden="true">↗</span>
                  </a>
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <section aria-labelledby="interested-in" className="mt-16 sm:mt-20">
        <SectionHeading id="interested-in">Interested in</SectionHeading>
        <p className="max-w-3xl font-display text-[clamp(1.6rem,3.2vw,2.6rem)] leading-[1.05] font-bold text-ink">
          <Separated items={site.interests} />
        </p>
      </section>
    </>
  );
}
