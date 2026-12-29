import { ExternalArticleList } from "../components/ExternalArticleCard";
import PageHeader from "../components/PageHeader";
import { PostList } from "../components/PostCard";
import SectionHeading from "../components/SectionHeading";
import { externalWriting } from "../data/externalWriting";
import { posts } from "../lib/blog";

export default function Blog() {
  // External articles, newest first.
  const external = [...externalWriting].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <PageHeader title="Blog">
        <p>Longer pieces on things I am learning, building, and trying to understand.</p>
      </PageHeader>

      <section aria-label="Posts">
        {posts.length > 0 ? (
          <PostList posts={posts} />
        ) : (
          <div className="border-y border-rule py-14 sm:py-20">
            <p className="font-display text-[clamp(2.2rem,6vw,4.5rem)] leading-[0.9] font-extrabold text-ink">
              No posts yet.
            </p>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">
              Posts will appear here as I publish them.
            </p>
          </div>
        )}
      </section>

      {/* Only shown once there is at least one external article. */}
      {external.length > 0 && (
        <section aria-labelledby="external-writing" className="mt-12">
          <SectionHeading id="external-writing">External writing</SectionHeading>
          <ExternalArticleList articles={external} />
        </section>
      )}
    </>
  );
}
