# Retrieval eval

Embedding model: `hashing-bow-1024` · top 6 chunks (what the agent sees) · 47 scored questions

| Metric | Value |
| --- | --- |
| hit@1 | 53.2% |
| hit@3 | 93.6% |
| hit@5 | 93.6% |
| MRR | 0.709 |
| recall@5 | 89.0% |

| Kind | Questions | hit@5 | MRR |
| --- | --- | --- | --- |
| single | 41 | 92.7% | 0.695 |
| multi | 3 | 100.0% | 1.000 |
| cross-lingual | 3 | 100.0% | 0.611 |

Top similarity: in-scope min 0.171, median 0.354; out-of-scope max 0.318

## Not ranked first

| id | rank | question | expected | got first |
| --- | --- | --- | --- | --- |
| q02 | 2 | Which RxJS operator should I use if new values must be ignored while the previous request is still running? | switchmap-mergemap-concatmap-exhaustmap-explained | tap-map-switchmap-explained |
| q06 | 2 | Every project in my workspace writes its own coverage file. How do I combine them into a single report? | how-to-generate-unified-coverage-reports-in-an-nx-workspace | nx-and-azure-devops-integration-for-test-and-coverage-reporting |
| q07 | 3 | How do I register the NgRx store, effects and router store without NgModules? | migrating-angular-to-ngrx-functional-apis-and-effects | updating-your-angular-app-to-ngrx-8 |
| q08 | miss | Is there a way to create mocks for all methods of an injected service automatically in Angular unit tests? | automatically-mock-your-angular-services-when-testing | how-to-generate-unified-coverage-reports-in-an-nx-workspace |
| q09 | 3 | How do I get rid of app.module and move my Angular app to standalone components, including routing? | migrating-to-angular-standalone-components | loading-configuration-before-your-angular-app-starts |
| q13 | 2 | What changed in version 12 of the angular-auth-oidc-client library? | angular-security-lib-angular-auth-oidc-client-released-in-v12 | authentication-and-authorization-with-angular-and-asp-net-core-using-oidc-and-oauth2 |
| q15 | 3 | How should I split a new Angular project into apps and libraries in an Nx workspace? | starting-angular-projects-with-nx | migrating-an-angular-nx-workspace-to-v17 |
| q16 | 2 | Why and how did you move a library's build from Travis to GitHub workflows? | moving-from-travisci-to-github-actions | build-and-debug-a-webapi-with-the-dotnet-cli-and-vscode |
| q17 | 2 | How do I build and deploy a .NET web API to an Azure Web App with a GitHub workflow? | deploy-a-net-asp-net-core-application-to-azure-with-github-actions | deploy-a-hugo-static-site-to-azure-with-github-actions |
| q18 | 2 | In a desktop app built with Electron and Angular, how do I catch the redirect after the user logs in at the identity server? | securing-an-electron-app-implemented-with-angular-using-oidc-and-oauth2 | securing-a-cordova-app-implemented-with-angular-using-oidc-and-oauth2 |
| q21 | 2 | How do I build a real-time todo list in C# running in the browser? | building-a-sample-todo-app-with-signalr-using-blazor-webassembly | how-to-work-with-the-q-promise-syntax-in-angularjs |
| q23 | miss | How do I load more items when the user scrolls to the bottom of a list, with the data kept in NgRx? | implement-endless-scroll-with-angular-ngrx-and-asp-net-core-webapi | how-to-work-with-the-q-promise-syntax-in-angularjs |
| q24 | 2 | How can I write my own code generator and share it with my team as a workspace plugin? | creating-an-angular-schematic-and-turn-it-into-an-nx-plugin | implement-endless-scroll-with-angular-ngrx-and-asp-net-core-webapi |
| q27 | 3 | How can each lazy loaded feature module register its own part of the NgRx state? | separating-state-into-angular-modules-with-ngrx | extending-the-ngrx-signal-store-with-a-custom-feature |
| q30 | miss | How can I make one injection token act as an alias for an existing service? | using-useclass-usefactory-usevalue-useexisting-with-treeshakeable-providers-in-angular | consuming-a-rest-api-with-angular-http-service-in-typescript |
| q34 | 2 | What should you have ready when you organize a community conference, and what would you do differently? | lessons-learnt-from-organizing-a-conference | angular-signals-vs-rxjs |
| q35 | 3 | Which services are missing when I register only the minimal MVC core instead of the full MVC stack? | the-difference-between-addmvc-and-addmvccore | starting-angular-projects-with-nx |
| q36 | 2 | Why should software consultants invest in people skills now that AI assistants write much of the code? | we-have-to-start-leading-teams | getting-started-with-visual-studio-code-angularjs-and-typescript |
| q39 | 3 | How do I build my first store with withState, withComputed and withMethods? | ngrx-signal-store-getting-started, extending-the-ngrx-signal-store-with-a-custom-feature | build-and-debug-a-webapi-with-the-dotnet-cli-and-vscode |
| q43 | 2 | Wie setze ich Paging mit einer ASP.NET WebAPI und AngularJS um, inklusive Gesamtanzahl der Einträge? | paging-in-einer-asp-net-webapi-und-angularjs | microsoft-techtalk-in-wallisellen |
| q46 | 3 | Welcher RxJS Operator bricht die vorherige Anfrage ab, wenn ein neuer Wert kommt? | switchmap-mergemap-concatmap-exhaustmap-explained, tap-map-switchmap-explained | meine-ersten-tage-mit-dem-surface-pro-3 |
| q47 | 2 | What makes a REST API more than just an API, according to the article on modern architectures for distributed systems? | eine-rest-api-ist-mehr-als-eine-api-moderne-architekturen-fuer-verteilte-systeme, how-to-build-a-great-restful-service | authentication-and-authorization-with-angular-and-asp-net-core-using-oidc-and-oauth2 |
