-- The "weekend" slots become Saturday and Sunday slots. A route that suited the weekend suits both days.
UPDATE routes
SET slots = replace(
      replace(slots, '"weekend_short"', '"sat_short","sun_short"'),
      '"weekend_long"', '"sat_long","sun_long"'
    )
WHERE slots LIKE '%weekend_%';
