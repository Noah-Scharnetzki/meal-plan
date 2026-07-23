/* Starter content so the app is usable on first open. All of it is editable
   or deletable — it exists to show the shape of a good recipe entry, especially
   the aisle field that makes the shopping list worth reading. */
(function (global) {
  'use strict';

  // qty values are for the stated `servings`; the planner scales from there.
  function R(name, servings, effort, minutes, reserve, tags, ings, notes) {
    return {
      id: Store.uid('rec'),
      name: name,
      servings: servings,
      effort: effort,
      minutes: minutes,
      isReserve: !!reserve,
      tags: tags || [],
      notes: notes || '',
      ingredients: ings.map(function (i) {
        return { name: i[0], qty: i[1], unit: i[2], aisle: i[3] };
      }),
      updatedAt: Date.now()
    };
  }

  function seed(state) {
    state.recipes = [
      R('Pasta with tomato & basil', 2, 'quick', 20, false, ['veggie', 'cheap'], [
        ['Spaghetti', 200, 'g', 'Dry Goods'],
        ['Tinned tomatoes', 400, 'g', 'Dry Goods'],
        ['Garlic', 2, 'pcs', 'Produce'],
        ['Basil', 1, 'pcs', 'Produce'],
        ['Parmesan', 40, 'g', 'Dairy & Eggs'],
        ['Olive oil', 20, 'ml', 'Dry Goods']
      ], 'Salt the pasta water properly — it is the whole sauce.'),

      R('Sheet-pan chicken & veg', 2, 'normal', 45, false, ['meat'], [
        ['Chicken thighs', 400, 'g', 'Meat & Fish'],
        ['Potatoes', 500, 'g', 'Produce'],
        ['Bell pepper', 2, 'pcs', 'Produce'],
        ['Red onion', 1, 'pcs', 'Produce'],
        ['Olive oil', 30, 'ml', 'Dry Goods'],
        ['Paprika powder', 5, 'g', 'Dry Goods']
      ], 'Everything on one tray, 200°C, 40 min. Almost no washing up.'),

      R('Red lentil curry', 4, 'normal', 40, false, ['veggie', 'batch', 'freezes'], [
        ['Red lentils', 300, 'g', 'Dry Goods'],
        ['Coconut milk', 400, 'ml', 'Dry Goods'],
        ['Tinned tomatoes', 400, 'g', 'Dry Goods'],
        ['Onion', 1, 'pcs', 'Produce'],
        ['Ginger', 20, 'g', 'Produce'],
        ['Curry powder', 15, 'g', 'Dry Goods'],
        ['Rice', 200, 'g', 'Dry Goods']
      ], 'Makes 4 — cook once, plan the leftovers on the next day.'),

      R('Shakshuka', 2, 'quick', 25, false, ['veggie', 'brunch'], [
        ['Eggs', 4, 'pcs', 'Dairy & Eggs'],
        ['Tinned tomatoes', 400, 'g', 'Dry Goods'],
        ['Bell pepper', 1, 'pcs', 'Produce'],
        ['Onion', 1, 'pcs', 'Produce'],
        ['Feta', 80, 'g', 'Dairy & Eggs'],
        ['Bread', 200, 'g', 'Bakery']
      ], ''),

      R('Sunday ragù', 2, 'big', 150, false, ['meat', 'weekend', 'freezes'], [
        ['Beef mince', 500, 'g', 'Meat & Fish'],
        ['Carrot', 2, 'pcs', 'Produce'],
        ['Celery', 2, 'pcs', 'Produce'],
        ['Onion', 1, 'pcs', 'Produce'],
        ['Red wine', 200, 'ml', 'Drinks'],
        ['Tinned tomatoes', 800, 'g', 'Dry Goods'],
        ['Tagliatelle', 250, 'g', 'Dry Goods']
      ], 'The long one. Plan it for a day you actually want to be in the kitchen.'),

      R('Miso noodle soup', 2, 'quick', 20, false, ['veggie'], [
        ['Ramen noodles', 200, 'g', 'Dry Goods'],
        ['Miso paste', 40, 'g', 'Dry Goods'],
        ['Spring onion', 3, 'pcs', 'Produce'],
        ['Mushrooms', 150, 'g', 'Produce'],
        ['Eggs', 2, 'pcs', 'Dairy & Eggs']
      ], ''),

      /* --- the reserve pool: low effort, shelf-stable, no fresh shopping --- */

      R('Grilled cheese & soup', 2, 'quick', 15, true, ['lazy'], [
        ['Bread', 200, 'g', 'Bakery'],
        ['Cheddar', 120, 'g', 'Dairy & Eggs'],
        ['Tinned soup', 400, 'ml', 'Dry Goods'],
        ['Butter', 30, 'g', 'Dairy & Eggs']
      ], 'Reserve meal — ingredients keep, so buy them once and leave them be.'),

      R('Frozen pizza night', 2, 'quick', 15, true, ['lazy'], [
        ['Frozen pizza', 2, 'pcs', 'Frozen'],
        ['Rocket', 60, 'g', 'Produce']
      ], 'Reserve meal — zero guilt.'),

      R('Eggs on toast', 2, 'quick', 10, true, ['lazy', 'cheap'], [
        ['Eggs', 4, 'pcs', 'Dairy & Eggs'],
        ['Bread', 150, 'g', 'Bakery'],
        ['Butter', 20, 'g', 'Dairy & Eggs']
      ], 'Reserve meal.'),

      R('Big salad & bread', 2, 'quick', 15, true, ['lazy', 'veggie'], [
        ['Salad mix', 200, 'g', 'Produce'],
        ['Cherry tomatoes', 250, 'g', 'Produce'],
        ['Cucumber', 1, 'pcs', 'Produce'],
        ['Bread', 150, 'g', 'Bakery'],
        ['Feta', 100, 'g', 'Dairy & Eggs']
      ], 'Reserve meal — only one with fresh stuff, so use it early in the week.')
    ];
  }

  global.seedState = seed;
})(window);
