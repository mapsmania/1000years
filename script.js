document.getElementById('start-game').addEventListener('click', () => {
  // Remove the intro div
  const introDiv = document.getElementById('intro');
  if (introDiv) {
    introDiv.remove(); // Removes the intro div from the DOM
  }

  // Optionally, you can also show the map or other game elements here
  // For example:
  document.getElementById('map').style.display = 'block'; // Show the map if it was hidden
  document.getElementById('year-gauge').style.display = 'block'; // Show the year gauge
});

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [30.8, 26.8], 
  zoom: 1.5 
});

map.addControl(new maplibregl.NavigationControl());

// Variables for game state
let questionRoundActive = false;
let questions = {};
let countriesWithQuestions = new Set();
let completedCountries = new Set(JSON.parse(localStorage.getItem('completedCountries')) || []);
let countryScores = JSON.parse(localStorage.getItem('countryScores')) || {}; // Store individual scores
let currentCountry = null;
let questionIndex = 0;
let remainingYears = 1000;
let questionScores = []; // Array to store scores for each question

// Function to update the remaining years display
function updateYearsDisplay() {
  document.getElementById('remaining-years').textContent = `Remaining Years: ${remainingYears}`;
  // Calculate progress percentage (2025 is full, 0 is empty)
  const progressPercentage = Math.max(0, (remainingYears / 1000) * 100);
  document.getElementById('year-progress').style.width = `${progressPercentage}%`;
}

// Load questions
fetch('questions.json')
  .then(response => response.json())
  .then(data => {
    questions = data;
    countriesWithQuestions = new Set(Object.keys(data));
  })
  .catch(error => console.error('Error loading questions:', error));

// The map's country labels (name:en) use full names, but some packs in questions.json
// are keyed by the shorter polygon names from countryjson.js. Map label name -> pack name.
const labelNameAliases = {
  'Bosnia and Herzegovina': 'Bosnia and Herz.',
  'Central African Republic': 'Central African Rep.',
  'Democratic Republic of the Congo': 'Dem. Rep. Congo',
  'Republic of the Congo': 'Congo',
  'Dominican Republic': 'Dominican Rep.',
  'Equatorial Guinea': 'Eq. Guinea',
  'Eswatini': 'eSwatini',
  'Falkland Islands': 'Falkland Is.',
  'Palestinian Territories': 'Palestine',
  'South Sudan': 'S. Sudan',
  'Solomon Islands': 'Solomon Is.',
  'The Bahamas': 'Bahamas',
  'The Gambia': 'Gambia',
  'Western Sahara': 'W. Sahara',
  'Northern Cyprus': 'N. Cyprus',
  'French Southern and Antarctic Lands': 'Fr. S. Antarctic Lands'
};

// Countries in countryjson.js that the base map gives no country name label.
// We draw our own labels for them in the 'label_country_extra' layer.
const extraCountryLabels = [
  { name: 'Somaliland', coords: [44.8, 9.9] }, // west of the base map's Somalia label (49.1, 8.4)
  { name: 'Western Sahara', coords: [-12.9, 24.5] },
  { name: 'Northern Cyprus', coords: [33.6, 35.27] },
  { name: 'Antarctica', coords: [0, -80] },
  { name: 'New Caledonia', coords: [165.6, -21.3] },
  { name: 'Puerto Rico', coords: [-66.5, 18.2] },
  { name: 'French Southern and Antarctic Lands', coords: [69.5, -49.3] }
];

function addExtraCountryLabels() {
  map.addSource('extra-country-labels', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: extraCountryLabels.map((c) => ({
        type: 'Feature',
        properties: { 'name:en': c.name }, // same property the base map labels use
        geometry: { type: 'Point', coordinates: c.coords }
      }))
    }
  });

  // Styled to match the base map's country labels
  map.addLayer({
    id: 'label_country_extra',
    type: 'symbol',
    source: 'extra-country-labels',
    layout: {
      'text-field': ['get', 'name:en'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9, 5, 17],
      'text-max-width': 6.25
    },
    paint: {
      'text-color': '#000',
      'text-halo-color': '#fff',
      'text-halo-width': 1,
      'text-halo-blur': 1
    }
  }, 'label_country_3'); // Below the base map's labels, so they win any overlap
}

// Map-style expression giving the pack name for a label feature
const labelCountryExpr = ['match', ['get', 'name:en'],
  ...Object.entries(labelNameAliases).flat(),
  ['get', 'name:en']
];

function updateCountryLabels() {
  const labelLayers = ['label_country_1', 'label_country_2', 'label_country_3', 'label_country_extra'];

  labelLayers.forEach((labelLayer) => {
    map.setPaintProperty(labelLayer, 'text-color', [
      'case',
      ['in', labelCountryExpr, ['literal', [...completedCountries]]],
      '#000000', // Completed countries (black)
      ['in', labelCountryExpr, ['literal', [...countriesWithQuestions]]],
      '#008000', // Countries with questions (green)
      '#FFFFFF'  // Default color (white)
    ]);

    // Draw completed country names in plain black: no blurred white halo
    map.setPaintProperty(labelLayer, 'text-halo-width', [
      'case',
      ['in', labelCountryExpr, ['literal', [...completedCountries]]],
      0, // Completed countries: no halo
      1  // Others: keep the base style's halo
    ]);

    // Update the text-field to include the score for completed countries
    map.setLayoutProperty(labelLayer, 'text-field', [
      'case',
      ['in', labelCountryExpr, ['literal', [...completedCountries]]],
      [
        'concat',
        ['get', 'name:en'], // Country name in English
        ' - ',
        ['to-string', ['get', labelCountryExpr, ['literal', countryScores]]] // Score for the country
      ],
      ['get', 'name:en'] // Default (country name in English only)
    ]);
  });
}

// Function to handle country clicks (labels or polygons)
function handleCountryClick(countryName) {
  if (completedCountries.has(countryName) || questionRoundActive) return;
  if (completedCountries.has(countryName)) return;

  if (questions[countryName]) {
    currentCountry = countryName;
    questionIndex = 0;
    questionScores = []; // Reset the question scores array
    displayQuestion();
    document.getElementById('answer-input').classList.remove('hidden');
    document.getElementById('check-answer-btn').classList.remove('hidden');
    document.getElementById('remaining-years').classList.remove('hidden');
  }
}

map.on('load', () => {
  updateYearsDisplay();
  addExtraCountryLabels(); // Labels for countries the base map does not name
  updateCountryLabels(); // Initialize labels with scores

  // Add the GeoJSON source
  map.addSource('polygon-data', {
    type: 'geojson',
    data: freeBus // Use the GeoJSON variable from countryjson.js
  });

  map.addLayer(
    {
      id: 'polygon-overlay',
      type: 'fill',
      source: 'polygon-data',
      paint: {
        'fill-color': [
          'case',
          // Check if the country is completed
          ['in', ['get', 'name'], ['literal', [...completedCountries]]],
          '#00FF00', // Green for completed countries
          // If country has questions (not completed), color it red
          ['in', ['get', 'name'], ['literal', [...countriesWithQuestions]]],
          '#FF0000', // Red for countries with questions
          '#888888' // Default gray for others (not completed and no questions)
        ],
        'fill-opacity': 0.5
      }
    },
    'label_country_extra' // Insert below all country label layers (extra, then the style's 3, 2, 1)
  );

  map.addLayer(
  {
    id: 'polygon-border',
    type: 'line',
    source: 'polygon-data',
    paint: {
      'line-color': [
        'case',
        ['in', ['get', 'name'], ['literal', [...completedCountries]]],
        '#FFFFFF', // White border for completed countries
        '#000000'  // Black border for others
      ],
      'line-width': 2
    }
  }
);


 // Hide unnecessary label layers
const layers = map.getStyle().layers;
layers.forEach((layer) => {
  if (
    layer.type === 'symbol' &&
    layer.id !== 'label_country_1' &&
    layer.id !== 'label_country_2' &&
    layer.id !== 'label_country_3' &&
    layer.id !== 'label_country_extra'
  ) {
    map.setLayoutProperty(layer.id, 'visibility', 'none');
  }
});

// Event listener for label clicks
map.on('click', (e) => {
  const features = map.queryRenderedFeatures(e.point, { layers: ['label_country_1', 'label_country_2', 'label_country_3', 'label_country_extra'] });
  if (features.length > 0) {
    const labelName = features[0].properties['name:en'];
    const countryName = labelNameAliases[labelName] || labelName;
    handleCountryClick(countryName);
  }
});


  // Event listener for polygon clicks
  map.on('click', 'polygon-overlay', (e) => {
    const features = map.queryRenderedFeatures(e.point, { layers: ['polygon-overlay'] });
    if (features.length > 0) {
      const countryName = features[0].properties.name;
      handleCountryClick(countryName);
    }
  });
});

document.getElementById('check-answer-btn').addEventListener('click', () => {
  const userAnswerRaw = document.getElementById('answer-input').value.trim().toLowerCase();
  const resultMessage = document.getElementById('result-message');
  const correctAnswerRaw = questions[currentCountry][questionIndex].Answer.toLowerCase();

  // Function to extract a valid year (handling BCE/BC)
  function parseYear(input) {
    let year = input.replace(/,/g, ''); // Remove commas (e.g., "1,000 BCE" → "1000 BCE")

    if (year.includes('bce') || year.includes('bc')) {
      return -parseInt(year); // Convert BCE/BC to negative number
    }

    return parseInt(year); // Convert normal years
  }

  const userAnswer = parseYear(userAnswerRaw);
  const correctAnswer = parseYear(correctAnswerRaw);

  if (isNaN(userAnswer) || isNaN(correctAnswer)) {
    resultMessage.textContent = 'Invalid input. Please enter a valid year.';
    resultMessage.style.color = 'orange';
    return;
  }

  // Calculate yearsOff regardless of whether the answer is correct or incorrect
  const yearsOff = Math.abs(userAnswer - correctAnswer);

  if (userAnswer === correctAnswer) {
    resultMessage.textContent = `Correct! It was ${correctAnswer}.`;
    resultMessage.style.color = 'green';
  } else {
    remainingYears -= yearsOff;
    updateYearsDisplay();

    resultMessage.textContent = `Incorrect. You were ${yearsOff} year(s) off. The correct year was ${correctAnswer}.`;
    resultMessage.style.color = 'red';

    if (remainingYears <= 0) {
      resultMessage.textContent = 'You have run out of years. Try Again';
      resultMessage.style.color = 'red';

      setTimeout(() => {
        closeQuestionContainer();
      }, 3000);

      return;
    }
  }

  // Store the yearsOff for this question
  questionScores.push(yearsOff);

  // Move to the next question or end sequence
  questionIndex++;
  if (questionIndex < 10) {
    displayQuestion();
  } else {
    markCountryComplete(currentCountry);
  }

  document.getElementById('answer-input').value = '';
});

function displayQuestion() {
  questionRoundActive = true;
  if (!currentCountry || questionIndex >= questions[currentCountry].length) {
    closeQuestionContainer();
    return;
  }

  const questionProgress = document.getElementById('question-progress');
  questionProgress.textContent = `Question ${questionIndex + 1} of 10`;

  // Add the flip effect
  questionProgress.classList.add('flip-effect');

  // Remove the flip effect class after the animation ends
  questionProgress.addEventListener('animationend', () => {
    questionProgress.classList.remove('flip-effect');
  }, { once: true });

  document.getElementById('question-text').innerHTML =
    `<strong>${currentCountry}</strong>: ${questions[currentCountry][questionIndex].Question}`;
  document.getElementById('question-container').style.display = 'block';
}

// Update the polygon color dynamically when a country is completed
function markCountryComplete(countryName) {
  countryScores[countryName] = remainingYears;
  localStorage.setItem('countryScores', JSON.stringify(countryScores));

  completedCountries.add(countryName);
  localStorage.setItem('completedCountries', JSON.stringify([...completedCountries]));

  updateCountryLabels();

  // Update the polygon color dynamically
  map.setPaintProperty('polygon-overlay', 'fill-color', [
    'case',
    ['in', ['get', 'name'], ['literal', [...completedCountries]]],
    '#00FF00', // Green for completed countries
    // Check if country has questions (not completed), color it red
    ['in', ['get', 'name'], ['literal', [...countriesWithQuestions]]],
    '#FF0000', // Red for countries with questions
    '#888888' // Default gray for others (not completed and no questions)
  ]);
  
  map.setPaintProperty('polygon-border', 'line-color', [
  'case',
  ['in', ['get', 'name'], ['literal', [...completedCountries]]],
  '#FFFFFF', // White border for completed countries
  '#000000'  // Black border for others
]);


  setTimeout(() => {
    displayQuestionScores(countryName);
  }, 3000);
}

function displayQuestionScores(countryName) {
  const questionContainer = document.getElementById('question-container');
  const questionText = document.getElementById('question-text');
  const resultMessage = document.getElementById('result-message');
  const questionProgress = document.getElementById('question-progress');

  document.getElementById('answer-input').classList.add('hidden');
  document.getElementById('check-answer-btn').classList.add('hidden');
  document.getElementById('remaining-years').classList.add('hidden');

  // Update the question progress to show "Results"
  questionProgress.textContent = 'Results';

  // Clear the previous content
  questionText.innerHTML = '';
  resultMessage.textContent = '';

  // Create a list to display the scores for each question
  const scoresList = document.createElement('ul');
  scoresList.id = 'scores-list'; // Add an ID for styling

  questionScores.forEach((score, index) => {
  const listItem = document.createElement('li');
  listItem.className = 'score-item'; // Add a class for styling

  // Retrieve the original question and year
  const questionText = questions[countryName][index].Question;
  const correctAnswer = questions[countryName][index].Answer;

  // Create a span for the question number
  const questionNumber = document.createElement('span');
  questionNumber.className = 'question-number';
  questionNumber.textContent = `${index + 1}: `;

  // Create a span for the actual question
  const questionContent = document.createElement('span');
  questionContent.className = 'question-content';
  questionContent.textContent = ` ${questionText} `;
    
  // Create a span for the year
  const yearContent = document.createElement('span');
  yearContent.className = 'years-content';
  yearContent.textContent = ` - ${correctAnswer} `;  

  // Create a span for the years off
  const yearsOff = document.createElement('span');
  yearsOff.className = 'years-off';
  yearsOff.textContent = ` (${score} years out)`;

  // Append elements to the list item
  listItem.appendChild(questionNumber);
  listItem.appendChild(questionContent);
  listItem.appendChild(yearContent); // Append correct year here
  listItem.appendChild(yearsOff);

  // Append the list item to the scores list
  scoresList.appendChild(listItem);
});

  // Add the scores list to the question container
  questionText.appendChild(scoresList);

  // Add a "Pick Another Country" button
  const pickAnotherCountryButton = document.createElement('button');
  pickAnotherCountryButton.classList.add('check-answer-btn');
  pickAnotherCountryButton.textContent = 'Pick Another Country';
  pickAnotherCountryButton.addEventListener('click', closeQuestionContainer);
  questionText.appendChild(pickAnotherCountryButton);

  // Show the question container
  questionContainer.style.display = 'block';
}

function closeQuestionContainer() {
  questionRoundActive = false;
  console.log('Closing question container...'); // Debug log
  
   // Clear the input box
  document.getElementById('answer-input').value = '';

  const questionContainer = document.getElementById('question-container');
  if (questionContainer) {
    console.log('Question container found:', questionContainer); // Debug log
    questionContainer.style.display = 'none';
  } else {
    console.error('Question container not found!'); // Debug log
  }

  const resultMessage = document.getElementById('result-message');
  if (resultMessage) {
    resultMessage.textContent = ''; // Clear the message
  } else {
    console.error('Result message element not found!'); // Debug log
  }

  currentCountry = null;
  questionIndex = 0;
  questionScores = []; // Reset the question scores array
  remainingYears = 1000;  // Reset years each time a country is finished
  updateYearsDisplay();  // Update the display with the new value
}

// Clear localStorage and reset game state
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.key === 'x') {
    localStorage.clear();
    countryScores = {}; // Reset scores in memory
    completedCountries.clear(); // Reset completed countries
    alert('Local storage cleared!'); // Notify the user
    location.reload(); // Reload the page to apply changes
  }
});

//lightning round

// Lightning Round Variables
let lightningRoundActive = false;
let lightningQuestions = [];
let currentLightningQuestion = null;
let lightningScore = 0;
let timerInterval;
let timeLeft = 60;

//  quickquiz button now calls stats
document.getElementById('quickquiz').addEventListener('click', displayStats);

// Helper function to shuffle array (Fisher-Yates algorithm)
function shuffleArray(array) {
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
}

// Function to check selected answer
function checkLightningAnswer(selectedAnswer) {
  const isCorrect = selectedAnswer === currentLightningQuestion.answer;
  
  if (isCorrect) {
    lightningScore++;
    document.getElementById('result-message').textContent = 'Correct!';
    document.getElementById('result-message').style.color = 'green';
  } else {
    document.getElementById('result-message').textContent = 
      `Incorrect! The correct answer was: ${currentLightningQuestion.answer}`;
    document.getElementById('result-message').style.color = 'red';
  }
  
  // Brief delay before next question
  setTimeout(() => {
    document.getElementById('result-message').textContent = '';
    showNextLightningQuestion();
  }, 1500);
}

// Function to update timer display
function updateTimerDisplay() {
  const progressPercentage = (timeLeft / 60) * 100;
  document.getElementById('year-progress').style.width = `${progressPercentage}%`;
  document.getElementById('remaining-years').textContent = `Time Left: ${timeLeft}s`;
}

function endLightningRound() {
  clearInterval(timerInterval);
  lightningRoundActive = false;
  
  // Show results
  document.getElementById('question-progress').textContent = 'Time\'s Up!';
  document.getElementById('question-text').innerHTML = `
    <h3>Lightning Round Complete!</h3>
    <p>You answered ${lightningScore} out of 10 questions correctly.</p>
    <button id="return-to-map" class="lightning-answer-btn">Return to Map</button>
  `;
  
  // Remove answer buttons if they exist
  const answerButtons = document.querySelector('.lightning-answers');
  if (answerButtons) answerButtons.remove();
  
  // Hide input and check answer button during results screen
  document.getElementById('answer-input').style.display = 'none';
  document.getElementById('check-answer-btn').style.display = 'none';
  
  // Add return to map handler
  document.getElementById('return-to-map').addEventListener('click', () => {
    document.getElementById('question-container').style.display = 'none';
    document.getElementById('map').style.display = 'block';
    document.getElementById('year-gauge').style.display = 'block';
    
    // Restore input and button for normal gameplay
    document.getElementById('answer-input').style.display = 'inline-block';
    document.getElementById('check-answer-btn').style.display = 'inline-block';
    document.getElementById('answer-input').value = ''; // Clear any previous input
    
    // Remove the "Time Left" message by clearing the content
    document.getElementById('remaining-years').textContent = '';
    
    // Reset the progress bar to full width (optional)
    document.getElementById('year-progress').style.width = '100%';
    
    resetLightningRound();
  });
}

// Function to reset lightning round state
function resetLightningRound() {
  lightningRoundActive = false;
  lightningQuestions = [];
  currentLightningQuestion = null;
  lightningScore = 0;
  timeLeft = 60;
  clearInterval(timerInterval);
}

// Updated Lightning Round Functions
function showNextLightningQuestion() {
  if (lightningQuestions.length === 0) {
    endLightningRound();
    return;
  }
  
  currentLightningQuestion = lightningQuestions.pop();
  
  // Update question display
  document.getElementById('question-progress').textContent = 
    `Question ${10 - lightningQuestions.length}/10`;
  document.getElementById('question-text').innerHTML = 
    `<strong>${currentLightningQuestion.country}</strong>: ${currentLightningQuestion.question}`;
  
  // Generate two wrong answers different from the correct answer
  const correctAnswer = currentLightningQuestion.answer;
  let wrongAnswer1, wrongAnswer2;
  
  do {
    wrongAnswer1 = generateRandomYear();
  } while (wrongAnswer1 === correctAnswer);
  
  do {
    wrongAnswer2 = generateRandomYear();
  } while (wrongAnswer2 === correctAnswer || wrongAnswer2 === wrongAnswer1);
  
  // Prepare answer options (1 correct + 2 generated wrong answers)
  let answerOptions = [correctAnswer, wrongAnswer1, wrongAnswer2];
  
  // Shuffle the answer options
  answerOptions = shuffleArray(answerOptions);
  
  // Create answer buttons
  const answerButtonsContainer = document.createElement('div');
  answerButtonsContainer.className = 'lightning-answers';
  
  answerOptions.forEach((answer) => {
    const button = document.createElement('button');
    button.className = 'lightning-answer-btn';
    button.textContent = answer;
    button.addEventListener('click', () => checkLightningAnswer(answer));
    answerButtonsContainer.appendChild(button);
  });
  
  // Clear previous buttons and add new ones
  const existingButtons = document.querySelector('.lightning-answers');
  if (existingButtons) existingButtons.remove();
  
  document.getElementById('question-container').appendChild(answerButtonsContainer);
  document.getElementById('question-container').style.display = 'block';
  
  // Hide input elements not needed for lightning round
  document.getElementById('answer-input').style.display = 'none';
  document.getElementById('check-answer-btn').style.display = 'none';
}

// Helper function to generate a random year between 1 and 2025
function generateRandomYear() {
  // 50% chance to generate a BC/BCE year
  if (Math.random() > 0.5) {
    const bcYear = Math.floor(Math.random() * 1000) + 1;
    return `${bcYear} BCE`;
  } else {
    const adYear = Math.floor(Math.random() * 2025) + 1;
    return `${adYear}`;
  }
}

// Update the lightning round initialization
function startLightningRound() {
  if (lightningRoundActive) return;
  
  // Hide other game elements
  document.getElementById('map').style.display = 'none';
  document.getElementById('year-gauge').style.display = 'block';
  
  // Setup lightning round
  lightningRoundActive = true;
  lightningScore = 0;
  timeLeft = 60;
  
  // Prepare random questions
  lightningQuestions = [];
  const allCountries = Object.keys(questions);
  
  // Get 1 question from 10 different random countries
  for (let i = 0; i < 10; i++) {
    const randomCountry = allCountries[Math.floor(Math.random() * allCountries.length)];
    if (questions[randomCountry] && questions[randomCountry].length > 0) {
      const randomQuestionIndex = Math.floor(Math.random() * questions[randomCountry].length);
      lightningQuestions.push({
        country: randomCountry,
        question: questions[randomCountry][randomQuestionIndex].Question,
        answer: questions[randomCountry][randomQuestionIndex].Answer
      });
    }
  }
  
  // Start timer
  updateTimerDisplay();
  timerInterval = setInterval(() => {
    timeLeft--;
    updateTimerDisplay();
    
    if (timeLeft <= 0) {
      endLightningRound();
    }
  }, 1000);
  
  // Show first question
  showNextLightningQuestion();
}

// Function to calculate game statistics
function calculateStats() {
  const completedCount = completedCountries.size;
  const totalCountries = countriesWithQuestions.size;
  const completionPercentage = totalCountries > 0 
    ? Math.round((completedCount / totalCountries) * 100) 
    : 0;
  
  // Calculate average score
  let totalScore = 0;
  let averageScore = 0;
  
  if (completedCount > 0) {
    for (const country of completedCountries) {
      totalScore += countryScores[country] || 0;
    }
    averageScore = Math.round(totalScore / completedCount);
  }
  
  return {
    completedCount,
    totalCountries,
    completionPercentage,
    averageScore
  };
}



// Function to display statistics
function displayStats() {
  const stats = calculateStats();
  
  // Clear the years display when showing stats
  document.getElementById('remaining-years').textContent = '';
  
  document.getElementById('question-progress').textContent = 'Game Statistics';
  document.getElementById('question-text').innerHTML = `
    <div class="stats-container">
      <h3>Your Progress</h3>
      <p>Countries Completed: ${stats.completedCount} / ${stats.totalCountries} (${stats.completionPercentage}%)</p>
      <p>Average Score: ${stats.averageScore} years remaining</p>
      <div class="progress-bar-container">
        <div class="progress-bar" style="width: ${stats.completionPercentage}%"></div>
      </div>
      <button id="return-to-map" class="check-answer-btn">Return to Map</button>
    </div>
  `;
  
  // Hide input elements not needed for stats display
  document.getElementById('answer-input').style.display = 'none';
  document.getElementById('check-answer-btn').style.display = 'none';
  
  // Show the question container
  document.getElementById('question-container').style.display = 'block';
  
  // Add return to map handler
  document.getElementById('return-to-map').addEventListener('click', () => {
    document.getElementById('question-container').style.display = 'none';
    document.getElementById('answer-input').style.display = 'inline-block';
    document.getElementById('check-answer-btn').style.display = 'inline-block';
  });
}
