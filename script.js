// Global variables
const video = document.getElementById('video');
const canvas = document.getElementById('output');
const ctx = canvas.getContext('2d');
const squatCountEl = document.getElementById('squat-count');
const statusEl = document.getElementById('status');
const startStopBtn = document.getElementById('start-stop-btn');
const switchCameraBtn = document.getElementById('switch-camera-btn');

let detector;
let poses;
let squatCount = 0;
let squatState = 'up'; // Can be 'up' or 'down'
let isRecording = false;
let currentFacingMode = 'user'; // 'user' for front, 'environment' for back
let videoStream;
let lastKneeAngle = 0; // For debugging display

const VIDEO_WIDTH = 640;
const VIDEO_HEIGHT = 480;

// --- FIX 1: ROBUST CAMERA START/SWITCH LOGIC ---
async function startVideoStream(facingMode) {
    // Stop any existing stream to release the camera
    if (videoStream) {
        videoStream.getTracks().forEach(track => track.stop());
    }

    try {
        videoStream = await navigator.mediaDevices.getUserMedia({
            'audio': false,
            'video': {
                facingMode: facingMode,
                width: VIDEO_WIDTH,
                height: VIDEO_HEIGHT,
            },
        });
    } catch (err) {
        console.error("Error accessing camera:", err);
        statusEl.innerText = `Error: ${err.name}. Does your device have a ${facingMode} camera?`;
        return; // Exit if we can't get the camera
    }

    video.srcObject = videoStream;
    // We must wait for the video to be ready to play
    await video.play();

    // Update canvas dimensions once video is loaded
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
}


async function init() {
    const detectorConfig = { modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING };
    detector = await poseDetection.createDetector(poseDetection.SupportedModels.MoveNet, detectorConfig);
    statusEl.innerText = 'Ready to Start!';

    await startVideoStream(currentFacingMode);
    detectPose();
}

function drawKeypoints(keypoints) {
    for (const keypoint of keypoints) {
        if (keypoint.score > 0.5) {
            ctx.beginPath();
            ctx.arc(keypoint.x, keypoint.y, 5, 0, 2 * Math.PI);
            ctx.fillStyle = '#1a73e8';
            ctx.fill();
        }
    }
}

function calculateAngle(a, b, c) {
    const rad = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
    let angle = Math.abs(rad * 180.0 / Math.PI);
    if (angle > 180.0) {
        angle = 360 - angle;
    }
    return angle;
}

// --- FIX 2: IMPROVED SQUAT COUNTING LOGIC ---
function processSquat(pose) {
    const keypoints = pose.keypoints;
    const leftHip = keypoints.find(k => k.name === 'left_hip');
    const rightHip = keypoints.find(k => k.name === 'right_hip');
    const leftKnee = keypoints.find(k => k.name === 'left_knee');
    const rightKnee = keypoints.find(k => k.name === 'right_knee');
    const leftAnkle = keypoints.find(k => k.name === 'left_ankle');
    const rightAnkle = keypoints.find(k => k.name === 'right_ankle');

    const confidenceThreshold = 0.5;

    if (
        leftHip.score > confidenceThreshold && rightHip.score > confidenceThreshold &&
        leftKnee.score > confidenceThreshold && rightKnee.score > confidenceThreshold &&
        leftAnkle.score > confidenceThreshold && rightAnkle.score > confidenceThreshold
    ) {
        const leftKneeAngle = calculateAngle(leftHip, leftKnee, leftAnkle);
        const rightKneeAngle = calculateAngle(rightHip, rightKnee, rightAnkle);
        const avgKneeAngle = (leftKneeAngle + rightKneeAngle) / 2;
        lastKneeAngle = avgKneeAngle; // Store for display

        // More forgiving thresholds
        const isDown = avgKneeAngle < 130; // User is in squat position
        const isUp = avgKneeAngle > 160;   // User is standing straight

        if (squatState === 'up' && isDown) {
            squatState = 'down';
            statusEl.innerText = 'Status: DOWN';
        } else if (squatState === 'down' && isUp) {
            squatState = 'up';
            squatCount++;
            squatCountEl.innerText = squatCount;
            statusEl.innerText = 'Status: UP';
        }
        return true;
    }
    lastKneeAngle = 0; // Reset if keypoints are not visible
    return false;
}

function drawDebugInfo() {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(10, 10, 200, 50);
    ctx.fillStyle = 'white';
    ctx.font = '20px Arial';
    ctx.fillText(`Knee Angle: ${Math.round(lastKneeAngle)}°`, 20, 40);
}

async function detectPose() {
    if (detector && video.readyState >= 3) { // Check if video has enough data
        poses = await detector.estimatePoses(video, { flipHorizontal: false });

        ctx.save();
        // The back camera should not be mirrored. The front camera should.
        if (currentFacingMode === 'user') {
            ctx.scale(-1, 1);
            ctx.translate(-canvas.width, 0);
        }
        // Draw the video feed first
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        // Then draw poses on top
        if (poses && poses.length > 0) {
            drawKeypoints(poses[0].keypoints);
            if (isRecording) {
                const keypointsVisible = processSquat(poses[0]);
                if (!keypointsVisible) {
                    statusEl.innerText = 'Make sure your full body is visible!';
                }
            }
        }
        ctx.restore(); // Restore context to draw debug text correctly
        
        // --- NEW FEATURE: DEBUG ANGLE DISPLAY ---
        drawDebugInfo();
    }
    requestAnimationFrame(detectPose);
}

startStopBtn.addEventListener('click', () => {
    isRecording = !isRecording;
    if (isRecording) {
        startStopBtn.innerText = 'Stop Recording';
        startStopBtn.classList.add('recording');
        statusEl.innerText = 'Recording...';
        squatCount = 0;
        squatCountEl.innerText = squatCount;
        squatState = 'up';
    } else {
        startStopBtn.innerText = 'Start Recording';
        startStopBtn.classList.remove('recording');
        statusEl.innerText = 'Paused';
    }
});

// Make the button handler async to await the stream start
switchCameraBtn.addEventListener('click', async () => {
    currentFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';
    statusEl.innerText = 'Switching camera...';
    await startVideoStream(currentFacingMode);
    statusEl.innerText = 'Camera switched!';
});

init();