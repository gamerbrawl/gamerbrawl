#!/usr/bin/env python3
"""
StudyFocus Backend API Testing
Tests all backend endpoints for the StudyFocus app
"""

import requests
import json
import base64
from PIL import Image
import io
import os
from datetime import datetime

# Get backend URL from frontend environment
BACKEND_URL = "https://productivityboost.preview.emergentagent.com"

def create_test_image():
    """Create a simple test image with real visual content"""
    # Create a 200x200 image with some visual content
    img = Image.new('RGB', (200, 200), color='white')
    
    # Add some visual elements - colored rectangles and text-like patterns
    pixels = img.load()
    
    # Add some colored rectangles and patterns
    for x in range(50, 150):
        for y in range(50, 100):
            pixels[x, y] = (255, 0, 0)  # Red rectangle
    
    for x in range(25, 175):
        for y in range(120, 140):
            pixels[x, y] = (0, 255, 0)  # Green rectangle
    
    # Add some diagonal lines for texture
    for i in range(200):
        if i < 200:
            pixels[i, i] = (0, 0, 255)  # Blue diagonal
        if 200-i-1 >= 0:
            pixels[i, 200-i-1] = (255, 255, 0)  # Yellow diagonal
    
    # Convert to base64
    buffer = io.BytesIO()
    img.save(buffer, format='PNG')
    img_base64 = base64.b64encode(buffer.getvalue()).decode('utf-8')
    
    return img_base64

def test_health_endpoints():
    """Test health check endpoints"""
    print("=" * 60)
    print("TESTING HEALTH ENDPOINTS")
    print("=" * 60)
    
    results = {}
    
    # Test GET /api/
    try:
        print(f"\n1. Testing GET {BACKEND_URL}/api/")
        response = requests.get(f"{BACKEND_URL}/api/", timeout=10)
        print(f"   Status Code: {response.status_code}")
        print(f"   Response: {response.json()}")
        
        if response.status_code == 200 and "StudyFocus API" in response.json().get("message", ""):
            results["root_endpoint"] = "PASS"
            print("   ✅ ROOT ENDPOINT: PASS")
        else:
            results["root_endpoint"] = "FAIL"
            print("   ❌ ROOT ENDPOINT: FAIL")
            
    except Exception as e:
        results["root_endpoint"] = f"ERROR: {str(e)}"
        print(f"   ❌ ROOT ENDPOINT ERROR: {str(e)}")
    
    # Test GET /api/health
    try:
        print(f"\n2. Testing GET {BACKEND_URL}/api/health")
        response = requests.get(f"{BACKEND_URL}/api/health", timeout=10)
        print(f"   Status Code: {response.status_code}")
        print(f"   Response: {response.json()}")
        
        if response.status_code == 200 and response.json().get("status") == "healthy":
            results["health_endpoint"] = "PASS"
            print("   ✅ HEALTH ENDPOINT: PASS")
        else:
            results["health_endpoint"] = "FAIL"
            print("   ❌ HEALTH ENDPOINT: FAIL")
            
    except Exception as e:
        results["health_endpoint"] = f"ERROR: {str(e)}"
        print(f"   ❌ HEALTH ENDPOINT ERROR: {str(e)}")
    
    return results

def test_chat_text():
    """Test chat API with text message"""
    print("\n" + "=" * 60)
    print("TESTING CHAT API WITH TEXT")
    print("=" * 60)
    
    try:
        print(f"\n3. Testing POST {BACKEND_URL}/api/chat (text)")
        
        payload = {
            "message": "Ciao! Puoi spiegarmi cosa è la fotosintesi?",
            "session_id": "test_session_123"
        }
        
        print(f"   Request payload: {json.dumps(payload, indent=2)}")
        
        response = requests.post(
            f"{BACKEND_URL}/api/chat",
            json=payload,
            headers={"Content-Type": "application/json"},
            timeout=30
        )
        
        print(f"   Status Code: {response.status_code}")
        
        if response.status_code == 200:
            response_data = response.json()
            print(f"   Response keys: {list(response_data.keys())}")
            print(f"   Session ID: {response_data.get('session_id')}")
            print(f"   Response length: {len(response_data.get('response', ''))}")
            print(f"   Response preview: {response_data.get('response', '')[:200]}...")
            
            # Check if response contains meaningful content
            ai_response = response_data.get('response', '')
            if (len(ai_response) > 10 and 
                response_data.get('session_id') == payload['session_id'] and
                ('fotosintesi' in ai_response.lower() or 'piante' in ai_response.lower() or 'luce' in ai_response.lower())):
                print("   ✅ CHAT TEXT API: PASS - AI generated relevant response")
                return "PASS"
            else:
                print("   ❌ CHAT TEXT API: FAIL - Response not relevant or too short")
                return "FAIL"
        else:
            print(f"   Response: {response.text}")
            print("   ❌ CHAT TEXT API: FAIL - Non-200 status code")
            return "FAIL"
            
    except Exception as e:
        print(f"   ❌ CHAT TEXT API ERROR: {str(e)}")
        return f"ERROR: {str(e)}"

def test_chat_image():
    """Test chat API with image analysis"""
    print("\n" + "=" * 60)
    print("TESTING CHAT API WITH IMAGE ANALYSIS")
    print("=" * 60)
    
    try:
        print(f"\n4. Testing POST {BACKEND_URL}/api/chat (image)")
        
        # Create test image
        print("   Creating test image with visual content...")
        test_image_base64 = create_test_image()
        print(f"   Image base64 length: {len(test_image_base64)}")
        
        payload = {
            "message": "Analizza questa immagine e dimmi cosa vedi",
            "session_id": "test_image_session_456",
            "image_base64": f"data:image/png;base64,{test_image_base64}"
        }
        
        print(f"   Request payload keys: {list(payload.keys())}")
        print(f"   Message: {payload['message']}")
        print(f"   Session ID: {payload['session_id']}")
        print(f"   Image data length: {len(payload['image_base64'])}")
        
        response = requests.post(
            f"{BACKEND_URL}/api/chat",
            json=payload,
            headers={"Content-Type": "application/json"},
            timeout=45  # Longer timeout for image processing
        )
        
        print(f"   Status Code: {response.status_code}")
        
        if response.status_code == 200:
            response_data = response.json()
            print(f"   Response keys: {list(response_data.keys())}")
            print(f"   Session ID: {response_data.get('session_id')}")
            print(f"   Response length: {len(response_data.get('response', ''))}")
            print(f"   Response preview: {response_data.get('response', '')[:300]}...")
            
            # Check if response contains image analysis
            ai_response = response_data.get('response', '')
            image_keywords = ['immagine', 'vedo', 'colore', 'rettangolo', 'linea', 'forma', 'rosso', 'verde', 'blu', 'giallo']
            
            if (len(ai_response) > 20 and 
                response_data.get('session_id') == payload['session_id'] and
                any(keyword in ai_response.lower() for keyword in image_keywords)):
                print("   ✅ CHAT IMAGE API: PASS - AI analyzed image content")
                return "PASS"
            else:
                print("   ❌ CHAT IMAGE API: FAIL - Response doesn't indicate image analysis")
                print(f"   Full response: {ai_response}")
                return "FAIL"
        else:
            print(f"   Response: {response.text}")
            print("   ❌ CHAT IMAGE API: FAIL - Non-200 status code")
            return "FAIL"
            
    except Exception as e:
        print(f"   ❌ CHAT IMAGE API ERROR: {str(e)}")
        return f"ERROR: {str(e)}"

def main():
    """Run all backend tests"""
    print("StudyFocus Backend API Testing")
    print(f"Backend URL: {BACKEND_URL}")
    print(f"Test started at: {datetime.now().isoformat()}")
    
    # Run all tests
    health_results = test_health_endpoints()
    chat_text_result = test_chat_text()
    chat_image_result = test_chat_image()
    
    # Summary
    print("\n" + "=" * 60)
    print("TEST SUMMARY")
    print("=" * 60)
    
    print(f"Root Endpoint (/api/): {health_results.get('root_endpoint', 'NOT TESTED')}")
    print(f"Health Endpoint (/api/health): {health_results.get('health_endpoint', 'NOT TESTED')}")
    print(f"Chat Text API: {chat_text_result}")
    print(f"Chat Image API: {chat_image_result}")
    
    # Overall status
    all_results = [
        health_results.get('root_endpoint'),
        health_results.get('health_endpoint'),
        chat_text_result,
        chat_image_result
    ]
    
    if all(result == "PASS" for result in all_results):
        print("\n🎉 ALL TESTS PASSED!")
        return True
    else:
        failed_tests = [i for i, result in enumerate(all_results) if result != "PASS"]
        print(f"\n❌ {len(failed_tests)} TEST(S) FAILED")
        return False

if __name__ == "__main__":
    success = main()
    exit(0 if success else 1)