# LIQA KABU

Online liquor store near Kabarak. One store, its own stock, delivery to the Kabu Eats places or pickup.

- `backend/`: API (Node, Express, Prisma, Postgres). See [backend/README.md](backend/README.md).
- `web/`: Preact + Vite PWA, the customer shop and the admin dashboard. See `web/README.md`.

---

# LIQA KABU: project files

Online liquor store near Kabarak. Saved here on 10 Dec 2026 (Kenya time) from the LIQA KABU project.

## Status

| Step | Status |
| --- | --- |
| 1. Plan (Blueprint v1) | Approved by Lakson, 9 Dec 2026 |
| 2. Screen flows (customer 11 screens, admin 10) | Approved by Lakson, 10 Dec 2026 |
| 3. Clickable mockup | Awaiting Lakson's approval. Still being edited (see note below) |
| 4. Backend | Next, after the mockup is approved. Not started |
| 5. Frontend | After the backend. Not started |

## Files

| File | What it is |
| --- | --- |
| [`PROJECT-OVERVIEW.md`](PROJECT-OVERVIEW.md) | **Start here.** Everything about the website in one place: goals, how Lakson works, status, tech stack, design choices (fonts, colours, locked showcase motion, bottle images), business decisions, liquor law requirements and legal watch, open items, Afterwork list, and the Eisenhower table of remaining work. |
| `LIQA-KABU-blueprint-v1.md` | Blueprint v1: summary, decisions, legal check, launch scope and Afterwork, user flows, screen flows, two order lifecycles, data model with ERD, server-side rules, stack, Eisenhower table, next steps. Copied from the live doc (revision 44). The four drawn diagrams (customer flow, admin flow, order lifecycles, ERD) are redrawn as Mermaid diagrams and a table, with the same content. |
| `mockup/canvas.json` | Mockup layout: which screen goes where on the canvas, and screen titles. |
| `mockup/Main.dc.html` | Screen 1: Age gate (18+). |
| `mockup/Home.dc.html` | Screen 2: Home, with the showcase carousel ("floating-stage-focus" motion) and shaded bottles. |
| `mockup/Product.dc.html` | Screen 3: Product page. |
| `mockup/Cart.dc.html` | Screen 4: Cart. |
| `mockup/Checkout.dc.html` | Screen 5: Checkout (till number, amount, M-Pesa code, delivery fee). |
| `mockup/Status.dc.html` | Screen 6: Order status (customer view). |
| `mockup/AdminOrder.dc.html` | Admin: order detail (payment match, dispatch, deliver). |

## Notes

- **Mockup snapshot.** The mockup is still being edited in the "Define liquor store platform blueprint" thread. These files are the version that was live on 10 Dec 2026 (artifact version 1796908221-5dee). The live, clickable version is always here: https://claude.ai/artifact/QEr7pki7o11xMg9nWyyTr9
- **Opening the mockup files.** The `.dc.html` files are the mockup's source. They load a `support.js` runtime from the Claude canvas, which is not included, so opened straight from this folder in a browser they show the layout and colours but not the animation or clicks. Use the link above for the working version.
- **Live blueprint.** https://claude.ai/artifact/864VRq1BJGCPq9PRagQKrn
- **Brand.** Fonts DM Serif Display + Inter. Colours #16246B royal blue, #F4EFE6 off-white, #FFFAFA snow, #7B1E2E maroon.
# Kabu-Liqour
