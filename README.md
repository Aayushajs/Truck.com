<div align="center">

<img src="docs/banner.webp" alt="Weather-Aware Truck Routing: the safest of up to three truck routes, rated for the hour the truck reaches each stretch of road" width="100%"/>

<h3>The safest truck route, rated for the hour you get there.</h3>

<p>Enter a trip and a load. Up to three routes come back, each checked against the wind, rain and snow<br/>forecast for the moment the truck reaches every stretch of road.</p>

<p>
<a href="https://spotter-full-stack-assiginment-whea.vercel.app/"><img alt="Open the live app" src="https://img.shields.io/badge/Open-Live%20app-007F59?style=for-the-badge&logo=vercel&logoColor=white"/></a>
</p>

<p>
<img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black"/>
<img alt="Django 5.2" src="https://img.shields.io/badge/Django-5.2-092E20?logo=django&logoColor=white"/>
<img alt="MapLibre GL" src="https://img.shields.io/badge/Map-MapLibre%20GL-396CB2?logo=maplibre&logoColor=white"/>
<img alt="Tests: 5,422 backend and 331 frontend" src="https://img.shields.io/badge/Tests-5%2C422%20%2B%20331%20passing-8EDBAE"/>
</p>

<p>
<a href="#try-it">Try it</a> ·
<a href="#screens">Screens</a> ·
<a href="#features">Features</a> ·
<a href="#how-it-works">How it works</a> ·
<a href="#running-it-locally">Run it</a> ·
<a href="#questions">Questions</a>
</p>

<img src="docs/screens.webp" alt="Four phones showing the app: the trip form over the highway, the recommended route with the route strips, the map with the forecast slider, and the best time to leave with breaks" width="100%"/>

</div>

## Try it

1. Open the [live app](https://spotter-full-stack-assiginment-whea.vercel.app/), or [run it locally](#running-it-locally).
2. Type where the truck starts and where it goes, or press **Use my location**. Pick the departure and the load.
3. Press **Plan routes**. In 8 to 20 seconds the recommended route is on a sign, with every route on the map.
4. Move the forecast slider, switch to **3D**, or press **Ride along** to follow the truck through the weather.

> [!TIP]
> **Copy trip link** puts the whole trip in a link: whoever opens it gets the form filled in.

## Screens

<table>
<tr>
<td width="50%"><img src="docs/overview.png" alt="The plan for Bozeman to Denver: the recommended route on the left, three routes over satellite land on the right, and the forecast four hours after departure"/></td>
<td width="50%"><img src="docs/ride.png" alt="Ride along: the camera follows the truck at dusk"/></td>
</tr>
<tr>
<td align="center"><b>The answer and the map</b><br/>Three routes, risk towers in 3D</td>
<td align="center"><b>Ride along</b><br/>Behind the truck, in its weather</td>
</tr>
<tr>
<td width="50%"><img src="docs/night.png" alt="The same trip at night, with the cities' lights"/></td>
<td width="50%"><img src="docs/start.png" alt="The start page: the trip form over a highway at dawn"/></td>
</tr>
<tr>
<td align="center"><b>Day and night</b><br/>Lit by the sun over the truck</td>
<td align="center"><b>Plan a trip</b><br/>Dawn, day, rain, snow, dusk and night go by</td>
</tr>
</table>

## Features

| | |
| :-- | :-- |
| **Safest route first** | Up to three routes, ranked by No Travel, Severe and High miles, then average risk and drive time. The page says why the top one won. |
| **Weather at the truck's hour** | Every checkpoint is rated for the hour the truck reaches it, with the load rules for wind. |
| **Map in 3D, day and night** | Satellite land, risk towers that rise and sink with the hour, trucks on every route, and Ride along. |
| **Best time to leave** | The soonest later departure that meets less bad weather, planned again with one click. |
| **Warnings and breaks** | US National Weather Service warnings on the route, and the breaks the hours-of-service rules require. |
| **Take it along** | A one-page trip sheet to print, and a link that opens the trip. |

<details>
<summary><b>The answer</b></summary>

- **A sign with the route to take,** its arrival and drive time, and why it ranks first.
- **Route strips** on one clock: each rises and changes colour where the truck meets worse weather.
- **Why this order:** the ranking table, with the row that decided it marked.
- **Checkpoints:** every checkpoint's ETA, wind, gusts, rain, snow and risk, filtered to the bad ones in one click.

</details>

<details>
<summary><b>The map</b></summary>

- **Forecast slider** from departure to 48 hours after it, with a chart of the corridor's risk by hour.
- **3D view:** risk squares stand up as towers; trucks become solid models.
- **Ride along:** the camera follows the truck, with rain, snow and wind drawn from its checkpoint's forecast.
- **Daylight** from the real sun over the truck, and the cities' lights at night.

</details>

