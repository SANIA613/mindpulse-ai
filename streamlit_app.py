import streamlit as st
import google.generativeai as genai
import PIL.Image
import json
import os
import time

# --- CONFIGURATION ---
# Set your Gemini API Key here or in environment variables
# GEMINI_API_KEY = "YOUR_API_KEY" 
# os.environ["GOOGLE_API_KEY"] = GEMINI_API_KEY

def setup_gemini():
    api_key = os.getenv("GOOGLE_API_KEY")
    if not api_key:
        st.warning("Please set GOOGLE_API_KEY in your environment variables.")
        return None
    genai.configure(api_key=api_key)
    return genai.GenerativeModel('gemini-1.5-flash-latest')

# --- ANALYSIS LOGIC ---
def analyze_biometrics(model, image=None, text_content=""):
    prompt = """
    Analyze the multimodal biometric data provided.
    Provide a JSON response with:
    1. face_emotion: Dominant facial emotion.
    2. stress_score: 0-100 score.
    3. analysis: A brief technical summary.
    4. text_sentiment: Sentiment of the provided text.
    """
    
    parts = [prompt]
    if image:
        parts.append(image)
    if text_content:
        parts.append(f"User Input Text: {text_content}")

    try:
        response = model.generate_content(parts)
        # Attempt to parse JSON from the response
        try:
            return json.loads(response.text.replace('```json', '').replace('```', ''))
        except:
            return {"error": "Failed to parse AI response"}
    except Exception as e:
        return {"error": str(e)}

# --- STREAMLIT UI ---
st.set_page_config(page_title="Cognitive Signal Hub", layout="wide")

st.markdown("""
    <style>
    .main {
        background-color: #0F1115;
        color: #E2E8F0;
    }
    .stMetric {
        background-color: #161B22;
        padding: 15px;
        border-radius: 10px;
        border: 1px solid #1F2937;
    }
    </style>
    """, unsafe_allow_label_with_html=True)

st.title("🛡️ Multimodal Biometric Analysis")
st.subheader("System: Cognitive Signal Translation [Python/Streamlit Edition]")

model = setup_gemini()

col1, col2 = st.columns([1, 1])

with col1:
    st.write("### Data Acquisition")
    img_file = st.camera_input("Capture Facial Landmark Data")
    text_input = st.text_input("Vocal/Text Input Simulation", placeholder="Type or describe state...")
    
    analyze_btn = st.button("EXECUTE ANALYSIS", use_container_width=True)

with col2:
    st.write("### Real-time Interpretation")
    
    if analyze_btn and model:
        with st.spinner("Processing biometric vectors..."):
            img = PIL.Image.open(img_file) if img_file else None
            result = analyze_biometrics(model, img, text_input)
            
            if "error" not in result:
                # Dashboard Metrics
                m1, m2, m3 = st.columns(3)
                m1.metric("Face Emotion", result.get("face_emotion", "N/A"))
                m2.metric("Stress Level", f"{result.get('stress_score', 0)}%")
                m3.metric("Sentiment", result.get("text_sentiment", "N/A"))
                
                # Analysis Detail
                st.info(f"**AI Interpretation:** {result.get('analysis', '')}")
                
                # Stress Gauge Simulation
                stress = result.get('stress_score', 0)
                st.progress(stress / 100, text=f"Neural Load: {stress}%")
            else:
                st.error(f"Analysis Failed: {result['error']}")
    else:
        st.info("Awaiting input data for signal processing...")

# Footer
st.sidebar.markdown("---")
st.sidebar.write("⚡ **Primary Engine:** Gemini 1.5 Flash")
st.sidebar.write("🟢 **Status:** Operational")
