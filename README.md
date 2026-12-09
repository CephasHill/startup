# NT Connect

> A React reading companion that helps people build a consistent New Testament reading habit.

[Live site](https://startup.peterhill.click) · [GitHub repository](https://github.com/CephasHill/startup) · [Development notes](notes.md)


## Project overview

NT Connect turns a structured New Testament reading plan into an approachable daily experience. Users can view assigned chapters, read the full New Testament, choose a translation, track progress, and explore social features designed to make reading more consistent and encouraging.

This project demonstrates a responsive React single-page application, client-side routing, reusable components, local state management with Context and Hooks, date-based reading logic, and a large set of structured Bible data. It was built as a BYU CS 260 project and developed incrementally through the course deliverables below.

## Highlights

- **Daily reading workflow:** Date-based chapter assignments, completion tracking, and streak-focused dashboard.
- **Reading experience:** Full New Testament navigation, chapter routes, verse numbering, footnotes, and translation selection.
- **Responsive interface:** Bootstrap and custom CSS create a consistent experience across desktop and mobile layouts.
- **Social study:** Users find friends by username or email, receive live friend-request updates, exchange paginated direct messages, and share selected verses with personal notes. Reading activity, typing indicators, read receipts, friend acceptance, and friend removal update live when recipients are connected.
- **Maintainable structure:** React components are organized by feature, with shared settings and progress managed through context providers.

## Run locally

```bash
npm install
npm run dev
```

Run the Express service in a second terminal:

```bash
npm install --prefix service
npm run dev:service
```

Then open the local URL printed by Vite. A production build can be created with `npm run build`.

## Testing

The test setup follows the CS 260 course approach: Playwright exercises the React application in Chromium, and Jest with Supertest exercises the Express endpoints.

Install the frontend and service dependencies, then install Playwright's browser once:

```bash
npm install
npm install --prefix service
npx playwright install chromium
```

Run both test suites from the repository root:

```bash
npm test
```

Or run a suite individually with `npm run test:frontend` or `npm run test:backend`. Playwright starts Vite automatically and mocks the API responses used by its browser tests. Backend tests use an in-memory database mock, so neither test suite needs MongoDB credentials or a running service.

## Elevator pitch

Building a daily Bible reading habit is hard to do entirely alone. NT Connect takes a structured New Testament reading plan and turns it into a clear, encouraging daily workflow. Users can explore assigned chapters, track their reading progress, choose a translation, and connect with other readers through friend requests, direct messages, and verse sharing. The project is designed to turn a typically solitary activity into a supportive, community-driven habit.

## Design and user experience

![Streak Tracking and Daily Assigned Readings](StreakAndAssignedReadings.png)
The home dashboard features a top-level progress bar, a live streak counter, and an interactive checklist of assigned readings for the current day.

![Active Reading Screen](ActiveReadingScreen.png)
The active reading interface provides a clean, readable canvas for the biblical text, complete with verse numbers, footnote support, and dropdowns for translation selection and user settings.

![Library Screen](LibraryScreen.png)
The library view allows users to seamlessly browse and navigate any part of the New Testament outside their assigned daily reading plan via a categorical tab system.

```mermaid
sequenceDiagram
    actor Reader
    actor Friend
    participant Server
    participant Database
    Reader->>Server: Sends a friend request
    Server->>Database: Persists the request
    Server-->>Friend: WebSocket friend-request-received
    Friend->>Server: Accepts the request
    Server->>Database: Persists the friendship
    Reader->>Server: Sends a message or completes a reading
    Server->>Database: Saves the message or progress
    Server-->>Friend: WebSocket message or reading activity
```

## Key features

- Authentication foundation: A dedicated login experience and course-planned registration and logout flow.
- Structured Reading Plans: Users can select the 5x5 Weekday Plan or start a 90-Day Sprint on a chosen date. The sprint reads the New Testament in order, assigning three chapters on eight days of each nine-day cycle and two chapters on the ninth, for all 260 chapters over 90 calendar days.
- Reading Interface: A clean, responsive library canvas to read chapters, complete with footnote support and multiple translations.
- Friends and direct messages: Users can send friend requests by username or email, accept requests, and remove friends. Reciprocal requests are reconciled, and existing message history is retained and paginated when a friendship ends.
- Collaborative study: Friends can exchange text messages and share selected verses with notes from the reading experience. Conversations scroll to the latest message when opened.
- Live updates: Connected users receive friend requests, friend acceptance/removal, messages, reading-completion activity, typing indicators, and read receipts without refreshing.
- Account-safe progress: Reading progress is cached per account, validated by the service, and streaks are derived from completed dates. Failed loads are surfaced without overwriting saved server progress.
- Input safeguards: Email addresses are normalized consistently, message sizes are bounded, and repeated login or message requests are rate limited.

## Technologies and implementation

The React frontend, Node.js service, authentication flow, Bible API integration, MongoDB persistence, and authenticated WebSocket delivery for social and reading updates are implemented.

- **HTML** - Semantic page structure supports the login, dashboard, reading, library, friends, and about views.
- **CSS and Bootstrap** - Responsive layouts, accessible contrast, reusable styles, and responsive navigation.
- **React and React Router** - A Vite-powered single-page application with feature-based components and route-based navigation.
- **React Context and Hooks** - Shared reading settings and account-scoped progress state, including persistence in browser local storage and synchronization with MongoDB.
- **Structured JSON data** - New Testament text and translation data are stored locally for fast chapter navigation without a network dependency.
- **Service integrations** - A Node.js/Express service provides authentication, progress and social APIs, a proxy endpoint for random New Testament verses, MongoDB persistence, and authenticated WebSocket delivery for friend requests, messages, reading-completion activity, typing indicators, and read receipts.

## Course deliverables

The following sections preserve the implementation evidence and rubric checklist used for the CS 260 course.

### 🚀 Specification Deliverable

> [!NOTE]
> Fill in this sections as the submission artifact for this deliverable. You can refer to this [example](https://github.com/webprogramming260/startup-example/blob/main/README.md) for inspiration.

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Git commit requirement) - *Created repository, regularly pushed commits across development, and linked `notes.md`.*
- [x] Proper use of Markdown - *Formatted using structured headers, inline bolding, lists, and an embedded Mermaid diagram.*
- [x] A concise and compelling elevator pitch - *Wrote an elevator pitch focusing on turning solitary Bible reading into a collaborative habit.*
- [x] Description of key features - *Detailed authentication, reading plans, reading UI, streaks, and real-time verse sharing.*
- [x] Description of how you will use each technology including your 3rd party API and use of WebSocket - *Specified the tech stack roles, including WebSocket live updates and the Bible API integration link.*
- [x] One or more rough sketches of your application. Images must be embedded in this file using Markdown image references. - *Embedded three design screenshots (Dashboard, Active Reading, and Library) with explanatory captions.*

### 🚀 AWS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] **Rented EC2 server** - *I rented an EC2 server.*
- [x] **Leased domain name** - *I leased the domain peterhill.click.*
- [x] **Server accessible** from my domain: [https://startup.peterhill.click](https://startup.peterhill.click) - *My website is accessible and supports HTTPS protocol.*

### 🚀 HTML deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **HTML pages** - Added a total of 5 pages (home, read, library, friends, about) for each component of my application.
- [X] **Proper HTML element usage** - I used proper use of HTML tags including BODY, NAV, MAIN, HEADER, FOOTER.
- [X] **Links** - Each of my pages has a nav menu that links to every other page.
- [X] **Text** - My application contains textual content (i.e. John 1)
- [X] **3rd party API placeholder** - I added a placeholder for a 3rd party API service call.
- [X] **Images** - I added a placeholder image.
- [X] **Login placeholder** - I added a login placeholder.
- [X] **DB data placeholder** - My New Testament texts will be held in the DB, and I added John 1.
- [X] **WebSocket placeholder** - I added the friends page where users can interact with each other and see each other's progress.

### 🚀 CSS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Visually appealing colors and layout. No overflowing elements.** - I added a blue and white visual theme to the whole app. There are no overflowing elements.
- [X] **Use of a CSS framework** - I used Bootstrap to get buttons and things working and looking nice.
- [X] **All visual elements styled using CSS** - All visual elements are styled with CSS.
- [X] **Responsive to window resizing using flexbox and/or grid display** - Responsive window resizing uses flexbox.
- [X] **Use of a imported font** - I added Roboto as a font from Google Fonts.
- [X] **Use of different types of selectors including element, class, ID, and pseudo selectors** - I used element selectors (body, main, footer), class selectors (.navbar, .page-shell, .content-panel, .reader-frame, etc.), pseudo-class selectors (.navbar-brand:hover, .nav-link:hover, .nav-link:active), descendant selectors (.hero-panel h1, .content-panel h2), and an ID selector (#live-updates) for the unique live activity region.

### 🚀 React part 1: Routing deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Bundled using Vite** - I bundled my project using Vite.
- [X] **Components** - I ported my components to use React.
- [X] **Router** - I refactored my code to use React to route the app between its pages.

### 🚀 React part 2: Reactivity deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **All functionality implemented or mocked out** - I separated the login from the home screen, including implementing home screen logic. I implemented the date-based assigned readings, including them in the Home and Read screens, meaning they display the correct reading for the day and allow the user to navigate to them easily and check them off when finished. I added the rest of the New Testament books, including parsing them from .usj files and converting them into usable JSON files. I changed the library screen to be aesthetically pleasing and added functionality to navigate the whole New Testament. I added support for the KJV, including parsing biblegateway.com for the text and converting it into usable JSON files. I implemented a mock friend activity live feed.
- [X] **Hooks** - I used hooks throughout the project including:
  - Storing the completed readings for the day.
  - Storing the chosen reading plan and Bible translation.
  - Storing the reading progress in the Library page.
  - Tracking the Library Browse Bible menu visibility, including listening for the Escape key to close it.

### 🚀 Service deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Node.js/Express HTTP service** - I installed the Node.js/Express HTTP service.
- [X] **Static middleware for frontend** - I used Express static middleware to serve the built React frontend and its assets from the service’s public directory.
- [X] **Calls to third party endpoints** - I incorporated a call to bible-api to request a random verse from the New Testament.
- [X] **Backend service endpoints** - I incorporated backend service endpoints for register, login, logout, random verse, and restricted.
- [X] **Frontend calls service endpoints** - In the frontend, I called the service endpoints for register, login, logout, random verse, and restricted, each when appropriate.
- [X] **Supports registration, login, logout, and restricted endpoint** - I added support for registration, login, logout, and restricted endpoints.
- [X] **Uses BCrypt to hash passwords** - I hashed passwords using BCrypt.

### 🚀 DB deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Stores data in MongoDB** - User accounts, authenticated daily reading progress, and streak data are loaded from and saved to MongoDB through the Express service.
- [x] **Stores credentials in MongoDB** - Account email addresses and bcrypt password hashes are stored in MongoDB; plaintext passwords are never stored.

### 🚀 WebSocket deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits).
- [x] **Backend listens for WebSocket connection** - The service authenticates WebSocket connections and tracks active connections by user.
- [x] **Frontend makes WebSocket connection** - The Friends page connects to the authenticated WebSocket endpoint and reconnects when the connection drops.
- [x] **Data sent over WebSocket connection** - Friend requests, friend acceptance/removal, direct messages, reading activity, typing indicators, and read receipts are broadcast to connected users.
- [x] **WebSocket data displayed** - Incoming updates refresh the friend-request list, conversations, unread counts, activity feed, and message status without a page refresh.
- [x] **Application is fully functional** - Friends and live social study features work alongside the reading plan and library.
