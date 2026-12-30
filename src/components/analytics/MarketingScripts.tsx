"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

// Every ad/analytics vendor the site loads:
//   - GTM init (also loads the Meta/LinkedIn/OpenAI tags it manages)
//   - GA4 config
//   - LinkedIn Insight
//   - Meta Pixel
// Rendered only off the /unsubscribe/ route. The unsubscribe page must not
// ship the visitor's email to any marketing vendor, which would happen the
// moment GTM or GA fire with ?email=... in the address bar. usePathname()
// returns the current path both during SSR and on the client, so the <Script>
// tags are omitted at first paint on that route rather than being pulled
// back out after hydration.

export function MarketingScripts() {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/unsubscribe")) return null;

  return (
    <>
      {/* Google Analytics */}
      <Script
        src="https://www.googletagmanager.com/gtag/js?id=G-GN7NVMP4TN"
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', 'G-GN7NVMP4TN');
        `}
      </Script>
      {/* LinkedIn Insight Tag */}
      <Script id="linkedin-insight" strategy="afterInteractive">
        {`
          _linkedin_partner_id = "9880252";
          window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
          window._linkedin_data_partner_ids.push(_linkedin_partner_id);
          (function(l) {
            if (!l){window.lintrk = function(a,b){window.lintrk.q.push([a,b])};
            window.lintrk.q=[]}
            var s = document.getElementsByTagName("script")[0];
            var b = document.createElement("script");
            b.type = "text/javascript"; b.async = true;
            b.src = "https://snap.licdn.com/li.lms-analytics/insight.min.js";
            s.parentNode.insertBefore(b, s);
          })(window.lintrk);
        `}
      </Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1"
          width="1"
          style={{ display: "none" }}
          alt=""
          src="https://px.ads.linkedin.com/collect/?pid=9880252&fmt=gif"
        />
      </noscript>
      {/* Meta Pixel */}
      <Script id="meta-pixel" strategy="afterInteractive">
        {`
          !function(f,b,e,v,n,t,s)
          {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
          n.callMethod.apply(n,arguments):n.queue.push(arguments)};
          if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
          n.queue=[];t=b.createElement(e);t.async=!0;
          t.src=v;s=b.getElementsByTagName(e)[0];
          s.parentNode.insertBefore(t,s)}(window, document,'script',
          'https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '1094571223342097');
          fbq('track', 'PageView');
        `}
      </Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1"
          width="1"
          style={{ display: "none" }}
          src="https://www.facebook.com/tr?id=1094571223342097&ev=PageView&noscript=1"
          alt=""
        />
      </noscript>
    </>
  );
}

// GTM is rendered as a separate client component so it also skips the
// unsubscribe route. Kept in the <head> via next/script's afterInteractive
// strategy which still injects the tag high enough for GTM to work.
export function GtmScript() {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/unsubscribe")) return null;

  return (
    <Script id="gtm-init" strategy="afterInteractive">
      {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
      new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
      j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
      'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
      })(window,document,'script','dataLayer','GTM-THQH822B');`}
    </Script>
  );
}

export function GtmNoscript() {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/unsubscribe")) return null;

  return (
    <noscript>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <iframe
        src="https://www.googletagmanager.com/ns.html?id=GTM-THQH822B"
        height="0"
        width="0"
        style={{ display: "none", visibility: "hidden" }}
      />
    </noscript>
  );
}
