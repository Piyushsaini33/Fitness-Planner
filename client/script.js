// --- THEME TOGGLE LOGIC ---
const themeToggle = document.getElementById('themeToggle');
const htmlElement = document.documentElement;

// Initialize theme
if (localStorage.getItem('theme') === 'dark' || (!('theme' in localStorage) && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    htmlElement.classList.add('dark');
}

themeToggle.addEventListener('click', () => {
    htmlElement.classList.toggle('dark');
    localStorage.setItem('theme', htmlElement.classList.contains('dark') ? 'dark' : 'light');
});

// --- CORE FORM & API LOGIC ---
document.getElementById("form").addEventListener("submit", async function(e) {
    e.preventDefault();

    const resultDiv = document.getElementById("result");
    const loader = document.getElementById("loader");
    const submitBtn = document.querySelector("button[type='submit']");

    // Gather Inputs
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

    // BMR Calculation (Mifflin-St Jeor Equation)
    let bmr = (gender === "male") 
        ? (10 * weight) + (6.25 * height) - (5 * age) + 5 
        : (10 * weight) + (6.25 * height) - (5 * age) - 161;

    let calories = Math.round(
        goal === "loss" ? (bmr * activity) - 500 :
        goal === "gain" ? (bmr * activity) + 500 :
        (bmr * activity)
    );

    // UI Feedback: Show Loader
    loader.classList.remove('hidden');
    loader.classList.add('flex');
    resultDiv.innerHTML = "";
    submitBtn.disabled = true;
    submitBtn.innerText = "Generating… ⏳";

    startLoaderText();

    try {
        const response = await fetch("https://fitness-planner-7v59.onrender.com/generate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                age, gender, height, weight, activity, goal, diet, injury, time,
                foodRestrictions: restriction,
                calories
            })
        });

        if (!response.ok) throw new Error("Server error");
        const data = await response.json();

        // History System
        const existingPlans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];
        const newPlan = { id: Date.now(), data, calories, savedAt: new Date().toLocaleString() };
        existingPlans.push(newPlan);
        localStorage.setItem("fitnessPlans", JSON.stringify(existingPlans));

        renderPlan(data, calories);

    } catch (error) {
        console.error(error);
        resultDiv.innerHTML = `
            <div class="bg-red-50 border border-red-200 text-red-700 p-6 rounded-3xl text-center">
                ❌ Something went wrong. Please check your connection and try again.
            </div>
        `;
    } finally {
        loader.classList.add('hidden');
        loader.classList.remove('flex');
        submitBtn.disabled = false;
        submitBtn.innerText = "Generate Plan";
        stopLoaderText();
    }
});

// --- RENDERING FUNCTIONS (TAILWIND STYLE) ---

function renderPlan(data, calories) {
    document.getElementById("result").innerHTML = `
        <div id="plan" class="space-y-6 fade-up">
            <div class="bg-brand text-white p-8 rounded-3xl shadow-xl text-center">
                <h2 class="text-lg opacity-80 uppercase tracking-widest font-bold">Daily Target</h2>
                <p class="text-5xl font-black mt-2">${calories} <span class="text-xl font-normal">kcal</span></p>
                <button onclick="downloadPDF()" class="mt-6 bg-white text-brand px-6 py-2 rounded-full font-bold text-sm hover:bg-gray-100 transition-colors">
                   📥 Download PDF Plan
                </button>
            </div>

            <div class="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-lg border border-gray-100 dark:border-gray-700">
                <h3 class="text-xl font-bold mb-4 flex items-center gap-2">🥗 Meal Plan</h3>
                <div class="grid grid-cols-1 gap-3">
                    ${renderDietPlan(data?.mealPlan)}
                </div>
            </div>

            <div class="space-y-4">
                <h3 class="text-xl font-bold px-2 flex items-center gap-2">🏋️ Workout Schedule</h3>
                ${renderWorkoutSchedule(data?.workoutPlan?.schedule || [])}
            </div>

            <div class="bg-yellow-50 dark:bg-yellow-900/20 p-6 rounded-3xl border border-yellow-100 dark:border-yellow-800">
                <h3 class="font-bold text-yellow-800 dark:text-yellow-400 mb-2">📝 Personal Notes</h3>
                <p class="text-sm italic">${data?.notes || "No additional notes provided."}</p>
            </div>
        </div>
    `;
}

function renderDietPlan(mealPlan) {
    if (!mealPlan) return "<p>No meal data available</p>";
    const meals = [
        { label: "Breakfast", data: mealPlan.breakfast, icon: "🌅" },
        { label: "Lunch", data: mealPlan.lunch, icon: "☀️" },
        { label: "Snacks", data: mealPlan.snacks, icon: "🍎" },
        { label: "Dinner", data: mealPlan.dinner, icon: "🌙" }
    ];

    return meals.map(m => `
        <div class="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-gray-50 dark:bg-gray-700/50 rounded-2xl border border-gray-100 dark:border-gray-600">
            <div class="flex items-center gap-3">
                <span class="text-2xl">${m.icon}</span>
                <div>
                    <p class="text-xs font-bold uppercase text-brand">${m.label}</p>
                    <p class="font-medium">${m.data?.name || "N/A"}</p>
                </div>
            </div>
            <div class="mt-2 sm:mt-0 text-right">
                <span class="text-xs font-bold bg-white dark:bg-gray-800 px-3 py-1 rounded-full shadow-sm">
                    ${m.data?.calories || "-"} kcal | P: ${m.data?.protein || "-"}
                </span>
            </div>
        </div>
    `).join("");
}

function renderWorkoutSchedule(schedule) {
    if (!schedule || schedule.length === 0) return `<p class="p-4 text-center italic">Rest Day or No data</p>`;

    return schedule.map(day => `
        <div class="bg-white dark:bg-gray-800 p-6 rounded-3xl shadow-md border border-gray-100 dark:border-gray-700">
            <div class="flex justify-between items-start mb-4">
                <h4 class="font-bold text-lg text-brand">${day.day}</h4>
                <span class="px-3 py-1 bg-brand/10 text-brand text-xs font-bold rounded-full">${day.focus}</span>
            </div>
            
            <p class="text-sm mb-4"><span class="opacity-60">Warm-up:</span> ${day.warmup}</p>

            <div class="space-y-3">
                ${day.exercises && day.exercises.length > 0 ? day.exercises.map(ex => `
                    <div class="p-3 bg-gray-50 dark:bg-gray-700/30 rounded-xl border-l-4 border-brand">
                        <p class="font-bold text-sm">${ex.name}</p>
                        <p class="text-xs opacity-70">${ex.sets} sets × ${ex.reps} reps | Rest: ${ex.rest}</p>
                    </div>
                `).join("") : `<p class="text-center py-4 bg-gray-50 dark:bg-gray-700/30 rounded-xl">🛌 Rest Day</p>`}
            </div>
        </div>
    `).join("");
}

// --- UTILITIES ---

let loaderInterval;
function startLoaderText() {
    const messages = ["Analyzing body stats...", "Calculating macros...", "Optimizing workouts...", "Finalizing plan..."];
    let i = 0;
    const loaderText = document.getElementById("loadingText");
    loaderInterval = setInterval(() => {
        if (loaderText) loaderText.textContent = messages[i % messages.length];
        i++;
    }, 1500);
}

function stopLoaderText() {
    clearInterval(loaderInterval);
}

document.getElementById("showHistory").addEventListener("click", () => {
    const plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];
    const historyDiv = document.getElementById("history");
    
    if (plans.length === 0) {
        historyDiv.innerHTML = "<p class='text-sm text-center py-4'>No saved plans yet</p>";
        return;
    }

    historyDiv.innerHTML = plans.map(plan => `
        <div class="flex items-center justify-between p-3 bg-gray-100 dark:bg-gray-700 rounded-xl mb-2">
            <p class="text-xs font-medium">${plan.savedAt}</p>
            <div class="flex gap-2">
                <button onclick="loadPlan(${plan.id})" class="text-xs bg-brand text-white px-3 py-1 rounded-lg">Load</button>
                <button onclick="deletePlan(${plan.id})" class="text-xs bg-red-500 text-white px-3 py-1 rounded-lg">Del</button>
            </div>
        </div>
    `).reverse().join("");
});

function loadPlan(id) {
    const plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];
    const selected = plans.find(p => p.id === id);
    if (selected) renderPlan(selected.data, selected.calories);
}

function deletePlan(id) {
    let plans = JSON.parse(localStorage.getItem("fitnessPlans")) || [];
    plans = plans.filter(p => p.id !== id);
    localStorage.setItem("fitnessPlans", JSON.stringify(plans));
    document.getElementById("showHistory").click();
}

async function downloadPDF() {
    const element = document.getElementById("plan");

    const opt = {
        margin: 10,
        filename: 'Piyush-fitness-plan.pdf',

        image: { 
            type: 'png', // 🔥 FIX: better than jpeg
            quality: 1
        },

        html2canvas: { 
            scale: 3, // 🔥 balanced (4 can lag)
            useCORS: true,
            backgroundColor: "#ffffff", // 🔥 VERY IMPORTANT
            letterRendering: true
        },

        jsPDF: { 
            unit: 'mm', 
            format: 'a4', 
            orientation: 'portrait'
        }
    };

    // 🔥 force clean background before capture
    element.style.backgroundColor = "#ffffff";

    await html2pdf().set(opt).from(element).save();
}