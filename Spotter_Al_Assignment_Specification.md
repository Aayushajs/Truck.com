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

