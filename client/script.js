document.getElementById("form").addEventListener("submit", async function(e) {
    e.preventDefault();

    document.getElementById("mainContainer").classList.add("active");

    const resultDiv = document.getElementById("result");
    const submitBtn = document.querySelector("button[type='submit']");

    let age = +document.getElementById("age").value;
    let gender = document.getElementById("gender").value;
    let height = +document.getElementById("height").value;
    let weight = +document.getElementById("weight").value;
    let activity = +document.getElementById("activity").value;
    let goal = document.getElementById("goal").value;
    let diet = document.getElementById("diet").value;
    let injury = document.getElementById("injury").value;
    let time = document.getElementById("time").value;
    let restriction = document.getElementById("restriction").value;

    //BMR Calculation
    let bmr;
    if (gender === "male") {
        bmr = 10 * weight + 6.25 * height - 5 * age + 5;
    } else {
        bmr = 10 * weight + 6.25 * height - 5 * age - 161;
    }

    let calories = Math.round(
        goal === "loss" ? bmr * activity - 500 :
        goal === "gain" ? bmr * activity + 500 :
        bmr * activity
    );

    //Show loader INSIDE result
    resultDiv.innerHTML = `
      <div class="result-card" style="text-align:center;">
        <div class="spinner"></div>
        <p id="loadingText">Generating your plan...</p>
      </div>
    `;

    submitBtn.disabled = true;
    submitBtn.innerText = "Generating… ⏳";

    startLoaderText();

    try {
        const response = await fetch("https://fitness-planner-7v59.onrender.com/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                age,
                gender,
                height,
                weight,
                activity,
                goal,
                diet,
                injury,
                time,
                foodRestrictions: restriction,
                calories
            })
        });

        if (!response.ok) throw new Error("Server error");

        const data = await response.json();

        // Save multiple plans (history system)
const existingPlans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];

const newPlan = {
  id: Date.now(),
  data: data,
  calories: calories,
  savedAt: new Date().toLocaleString()
};

existingPlans.push(newPlan);

localStorage.setItem("fitnessPlans", JSON.stringify(existingPlans));

        stopLoaderText();

        //Render final result
        renderPlan(data, calories);

    } catch (error) {
        console.error(error);

        stopLoaderText();

        resultDiv.innerHTML = `
          <div class="result-card">
            <p style="color:red; text-align:center;">
              ❌ Something went wrong. Please try again.
            </p>
          </div>
        `;
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerText = "Generate Plan";
    }
});

document.getElementById("showHistory").addEventListener("click", () => {
  const plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];

  const historyDiv = document.getElementById("history");

  if (plans.length === 0) {
    historyDiv.innerHTML = "<p>No saved plans yet</p>";
    return;
  }

  historyDiv.innerHTML = plans.map(plan => `
    <div class="history-card">
      <p><b>${plan.savedAt}</b></p>

      <button type="button" onclick="loadPlan(${plan.id})">Load</button>
<button type="button" onclick="deletePlan(${plan.id})">Delete</button>
    </div>
  `).join("");
});


//Render Full Plan
function renderPlan(data, calories) {
  document.getElementById("result").innerHTML = `
    <div class="result-card" id="plan">

      <h2>🔥 Daily Calories</h2>
      <p class="calories">${calories} kcal</p>

      <button id="downloadBtn" onclick="downloadPDF()">
    Download PDF
  </button>

      <div class="section">
        <h3>🥗 Meal Plan</h3>
        ${renderDietPlan(data?.mealPlan)}
      </div>

      <div class="section">
        <h3>🏋️ Workout Plan</h3>
        ${renderWorkoutSchedule(data?.workoutPlan?.schedule || [])}
      </div>

      <div class="section">
        <h3>📝 Notes</h3>
        <p>${data?.notes || "No additional notes"}</p>
      </div>

    </div>
  `;
}

function renderDietPlan(mealPlan) {
  if (!mealPlan) return "<p>No meal data available</p>";

  function renderMeal(title, meal) {
    return `
      <div class="meal-item">
        <p>
          <span>${title}:</span> ${meal?.name || "N/A"}
        </p>
        <p class="meal-meta">
          Calories: ${meal?.calories || "-"} | 
          Protein: ${meal?.protein || "-"}
        </p>
      </div>
    `;
  }

  return `
    ${renderMeal("Breakfast", mealPlan.breakfast)}
    ${renderMeal("Lunch", mealPlan.lunch)}
    ${renderMeal("Dinner", mealPlan.dinner)}
    ${renderMeal("Snacks", mealPlan.snacks)}
  `;
}


//Render Workout Days
function renderWorkoutSchedule(schedule) {

  if (schedule && schedule.length > 0) {

    return schedule.map(day => {

      let exercisesHTML = "";

      if (day.exercises && day.exercises.length > 0) {
        exercisesHTML = `
          <ul>
            ${day.exercises.map(ex => `
              <li>
                <strong>${ex.name}</strong><br>
                ${ex.sets} sets × ${ex.reps} reps <br>
                Rest: ${ex.rest}
              </li>
            `).join("")}
          </ul>
        `;
      } else {
        exercisesHTML = `<p>Rest Day 🛌</p>`;
      }

      return `
        <div class="day-card">
          <h4>${day.day} - ${day.focus}</h4>
          <p><b>Warm-up:</b> ${day.warmup}</p>

          <div>
            <b>Exercises:</b>
            ${exercisesHTML}
          </div>

          <p><b>Cooldown:</b> ${day.cooldown}</p>
        </div>
      `;
    }).join("");
  }

  return `<p>⚠️ Workout data not available</p>`;
}


//Loader Text Animation
let interval;

function startLoaderText() {
  const messages = [
    "Analyzing your body...",
    "Creating your workout...",
    "Planning your meals...",
    "Almost done..."
  ];

  let i = 0;

  interval = setInterval(() => {
    const loaderText = document.getElementById("loadingText");
    if (loaderText) {
      loaderText.textContent = messages[i % messages.length];
      i++;
    }
  }, 1500);
}

function stopLoaderText() {
  clearInterval(interval);
}

function loadPlan(id) {
  event?.preventDefault();
  const plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];

  const selected = plans.find(p => p.id === id);

  if (!selected) return;

  renderPlan(selected.data, selected.calories);
}

function deletePlan(id) {
  let plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];

  plans = plans.filter(p => p.id !== id);

  localStorage.setItem("fitnessPlans", JSON.stringify(plans));

  // refresh history
  document.getElementById("showHistory").click();
}

function downloadPDF() {
const data = document.getElementById("plan");

const calories = data.querySelector(".calories")?.innerText || "";
const sections = data.querySelectorAll(".section");

let mealText = "";
let workoutText = "";
let notesText = "";

sections.forEach(sec => {
const title = sec.querySelector("h3")?.innerText || "";
const text = sec.innerText;

if (title.includes("Meal")) mealText = text;
else if (title.includes("Workout")) workoutText = text;
else if (title.includes("Notes")) notesText = text;

});

const pdfContent = `



  <h1 style="
    text-align:center;
    margin: 0 0 10px 0;
    color: #00a86b;
  ">
    AI Fitness Planner
  </h1>

  <p style="
    text-align:center;
    font-size:12px;
    margin: 0 0 10px 0;
    color:#555;
  ">
    <a href="https://www.instagram.com/piyushsaini.in?igsh=MXRiZWl3c3Zua2ZoYg==" target="_blank">📸 Instagram</a> | <a href="https://m.youtube.com/@piyushsaini_in?fbclid=PAdGRleARR4oRleHRuA2FlbQIxMQBzcnRjBmFwcF9pZA8xMjQwMjQ1NzQyODc0MTQAAafamLJlmfA3WT6-WeEefCfd197MIWWETiHy9-wuzpRnsCwlXjtXhPUGoEoVTQ_aem_CYqjl70XbkfkgCpR0qISXA" target="_blank">▶ YouTube</a>
  </p>

  <hr style="margin:10px 0;"/>

  <h2 style="margin:10px 0 5px;color: #000">🔥 Daily Calories</h2>
  <p style="font-size:18px; font-weight:bold; margin:0 0 10px;">
    ${calories}
  </p>

  <hr style="margin:10px 0;"/>

  <h2 style="margin:10px 0 5px;">Meal Plan</h2>
  <pre style="
    white-space: pre-wrap;
    background:#f5f5f5;
    padding:12px;
    border-radius:8px;
    margin:0 0 10px;
    color:#000;
  ">${mealText}</pre>

  <h2 style="
    margin:10px 0 5px;
    page-break-before: avoid;
  ">
    Workout Plan
  </h2>

  <pre style="
    white-space: pre-wrap;
    background:#f5f5f5;
    padding:12px;
    border-radius:8px;
    margin:0 0 10px;
    color:#000;
  ">${workoutText}</pre>

  ${notesText ? `
    <h2 style="margin:10px 0 5px;">Notes</h2>
    <pre style="
      white-space: pre-wrap;
      background:#f5f5f5;
      padding:12px;
      border-radius:8px;
      margin:0;
      color:#000;
    ">${notesText}</pre>
  ` : ""}

</div>

`;

const tempDiv = document.createElement("div");
tempDiv.innerHTML = pdfContent;
document.body.appendChild(tempDiv);

const opt = {
margin: 0,
filename: "piyush-fitness-plan.pdf",
image: { type: "jpeg", quality: 1 },
html2canvas: {
scale: 3,
backgroundColor: "#ffffff",
scrollY: 0
},
jsPDF: {
unit: "mm",
format: "a4",
orientation: "portrait"
},
pagebreak: {
mode: ["css", "legacy"] // 🔥 FIXED
}
};

html2pdf().set(opt).from(tempDiv).save().then(() => {
document.body.removeChild(tempDiv);
});
}

window.addEventListener("scroll", () => {
  const el = document.querySelector(".fade-up");

  if (window.scrollY > 100) {
    el.classList.add("hide");
  } else {
    el.classList.remove("hide");
  }
});

