import { Contact } from "@/components/sections/Contact";
import { BlogNav } from "@/components/blog/BlogNav";
import { BlogFooter } from "@/components/blog/BlogFooter";
import { SiteJsonLd } from "@/components/seo/OrgJsonLd";

export default function BlogLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <BlogNav />
      {children}
      <Contact />
      <BlogFooter />
      <SiteJsonLd />
    </>
  );
}
