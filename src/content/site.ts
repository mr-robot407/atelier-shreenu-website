export const site = {
  name: "Atelier Shreenu",
  tagline: "Architecture & Interior Design",
  founded: 2025,
  description:
    "Atelier Shreenu — refined architecture & interior design for those who live with intention. Bespoke homes across India. By The Vrindavan Project.",
  founders: "Ranjeet & Shreenu Mukherjee",
  // Flip to true once the Google Calendar OAuth re-authorisation is done
  // and /as-email-agent/AGENT_ENABLED is set to true in SSM. While false,
  // project enquiries land on /thank-you/ with an email acknowledgement
  // instead of being pushed into /book/ (which shows the paused state).
  bookingsOpen: false,

  contact: {
    email: "info@ateliershreenu.com",
    whatsapp: "919560208195",
    address: {
      line1: "Palam Vihar",
      line2: "Gurugram",
      city: "Gurugram",
      state: "Haryana",
      postal: "122017",
      country: "India",
    },
    mapsUrl: "https://maps.app.goo.gl/r5N5uGP7yKWBGSdh7",
  },

  social: {
    instagram: "https://www.instagram.com/ateliershreenu/",
    facebook: "https://www.facebook.com/The.Vrindavan.Project/",
    linkedin: "https://www.linkedin.com/company/the-vrindavan-project/",
    youtube: "https://www.youtube.com/@AtelierShreenu",
  },

  nav: [
    { label: "Work", href: "#work" },
    { label: "Approach", href: "#approach" },
    { label: "Studio", href: "#studio" },
    { label: "Press", href: "#press" },
    { label: "Contact", href: "#contact" },
  ],

};
