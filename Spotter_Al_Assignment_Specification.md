Spotter AI --- Full-Stack Developer Assignment
Project: Weather-Aware Truck Routing
Goal: Build a web application that helps truck drivers compare
route options and choose the safest practical route using weather
conditions, cargo/load weight, and estimated travel time.

1. Assignment Overview
Build a full-stack web application using:
- Frontend: React
- Backend: Django
- Mapping and routing: A third-party routing/geocoding provider is
  allowed.
- Weather data: A third-party weather API is allowed.
The application should let a user enter a trip, generate up to three
route alternatives, evaluate weather conditions along each route at the
estimated time the truck reaches each checkpoint, calculate risk, and
recommend the best route.

You do not need to build your own routing engine. You may use
external routing, geocoding, and weather APIs.
2. Time Limit and Submission
- Maximum time: 4 days
- Maximum effort: 16 working hours
- Required deliverables:
  1. GitHub repository containing the source code.
  2. Hosted/deployed application.
  3. Loom walkthrough video of approximately 5--10 minutes.
The walkthrough should demonstrate the main user journey, explain the
important engineering decisions, and identify any known limitations.
3. User Inputs
The application must collect:

  Input            Description
  Origin           Starting location for the truck
Destination      Final destination
Departure date   Date the trip begins
Departure time   Planned departure time
Load weight      Cargo weight, in pounds (lb)

Validate required fields and provide clear feedback for invalid or
incomplete input.
4. Route Generation
After the user submits the trip:
1. Resolve the origin and destination.
2. Request route alternatives from a routing provider.
3. Generate up to three route options.
4. Obtain route geometry and route distance/duration information.
5. Sample weather conditions along each route.
6. Evaluate risk using the weather thresholds and load-weight rules
   below.
7. Rank the routes and recommend the safest practical option.
If the routing provider returns fewer than three alternatives, show the
available alternatives rather than inventing routes.
5. Weather Checkpoints and ETA
Sample weather along each route at configurable checkpoint intervals:
- 10 miles
- 25 miles
- 50 miles
For each checkpoint:
1. Determine its location along the route.
2. Estimate when the truck will reach it using the departure time and
   route progress/ETA.
3. Request or select the weather forecast corresponding to that
   estimated arrival time.
4. Classify the weather risk.
5. Display the checkpoint, ETA, weather values, and risk level.
Important: Weather must be evaluated against the truck's estimated
arrival time at the checkpoint---not simply against the time when the
user submits the form.

The interface should make checkpoint-level risk understandable and allow
users to inspect the conditions behind a route's score.
6. Weather Risk Classification
Classify wind, rain, and snow using the following thresholds.
6.1 Wind speed
  Risk level           Wind speed
  Low                Below 25 mph
Moderate             25--34 mph
High                 35--44 mph
Severe               45--54 mph
No Travel      55 mph or higher
6.2 Rain intensity
  Risk level       Rain intensity
  Low            Below 0.10 in/hr
Moderate       0.10--0.25 in/hr
High           0.25--0.50 in/hr
Severe         0.50--1.00 in/hr
No Travel      Above 1.00 in/hr
6.3 Snow intensity
  Risk level      Snow intensity
  Low            Below 0.5 in/hr
Moderate        0.5--1.0 in/hr
High            1.0--2.0 in/hr
Severe          2.0--3.0 in/hr
No Travel      Above 3.0 in/hr

Use consistent boundary handling in the implementation and tests. In
particular, preserve the assignment's stated distinction between 55
mph or higher for wind and above the listed maximum for rain and
snow.
7. Load-Weight Risk Rules
Apply the additional load-sensitive rules:

  Weather condition             Load condition         Required risk treatment
  Wind speed 55 mph or higher   Any load               No Travel
Wind speed 45--54 mph         Load above 30,000 lb   No Travel
Wind speed 35--44 mph         Load above 40,000 lb   Severe

These rules must be applied in addition to the base weather
classification. Make the rule precedence explicit in code and cover it
with tests.
8. Route Risk Calculation and Recommendation
Evaluate all route checkpoints and summarize risk across the route.

The assignment's recommendation priority is:
1. Fewest Severe miles
2. Fewest High-risk miles
3. Lowest average risk
4. Shortest travel time
Use this priority consistently when ranking routes. Do not silently
replace it with a different scoring order.

The UI should explain why a route was recommended. Show enough
information for a user to compare routes rather than presenting only a
single opaque score.

Suggested route summary information:
- Total distance
- Estimated travel time and arrival time
- Severe-risk miles
- High-risk miles
- Average risk
- Checkpoint count
- Overall risk summary
- Recommendation status
If a route contains a No Travel condition, make that condition highly
visible. The supplied recommendation priority lists Severe miles, High
miles, average risk, and travel time; document any additional No Travel
handling rather than quietly changing the specified ranking algorithm.
9. Frontend Requirements
The React application should provide a clear, responsive interface for
the complete trip-planning workflow.
9.1 Trip form
- Origin and destination inputs
- Departure date and time
- Load weight
- Form validation
- Clear loading and error feedback
9.2 Route comparison
- Display up to three route options.
- Show distance, duration, ETA, and risk summaries.
- Clearly identify the recommended route.
- Allow the user to select a route and inspect its details.
9.3 Interactive map
Display:
- Route alternatives with distinguishable route lines.
- Selected route and its checkpoints.
- Checkpoint markers and risk levels.
- Useful map interactions such as zooming and selecting a checkpoint.
The map should remain usable on common desktop and mobile screen sizes.
9.4 Weather heatmap and forecast slider
Provide a weather heatmap along the route corridor and a forecast-time
slider covering 0--48 hours.

The slider should let the user explore forecast conditions over the
supported time window. The map and relevant weather details should
update coherently with the selected forecast time.

